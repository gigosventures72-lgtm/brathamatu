<?php

namespace App\Services\Pos;

use App\Models\PosTerminal;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Notifications\NotificationService;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\ValidationException;

final class PosOperatingHours
{
    public const SETTING_KEY = 'pos.operating_hours';

    private const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

    private const ADMIN_ROLE_SLUGS = ['business-owner', 'business-admin', 'pos-manager'];

    private const NOTIFY_THROTTLE_SECONDS = 6 * 60 * 60;

    public function __construct(
        private readonly NotificationService $notifications,
        private readonly PosFraudDetectionService $fraud,
    ) {}

    /**
     * Normalized weekly schedule. When the tenant has never saved hours the
     * feature is disabled and POS behaviour is unchanged.
     *
     * @return array{enabled: bool, days: array<string, array{open: string, close: string, closed: bool}>}
     */
    public function config(Tenant $tenant): array
    {
        $stored = $tenant->setting(self::SETTING_KEY);
        $stored = is_array($stored) ? $stored : [];
        $storedDays = is_array($stored['days'] ?? null) ? $stored['days'] : [];

        $days = [];
        foreach (self::DAY_KEYS as $key) {
            $day = is_array($storedDays[$key] ?? null) ? $storedDays[$key] : [];
            $days[$key] = [
                'open' => $this->normalizeTime($day['open'] ?? null) ?? '08:00',
                'close' => $this->normalizeTime($day['close'] ?? null) ?? '17:00',
                'closed' => (bool) ($day['closed'] ?? false),
            ];
        }

        return [
            'enabled' => (bool) ($stored['enabled'] ?? false),
            'days' => $days,
        ];
    }

    /**
     * Live open/closed status evaluated in the tenant's timezone.
     *
     * @return array<string, mixed>
     */
    public function status(Tenant $tenant, ?CarbonInterface $at = null): array
    {
        $config = $this->config($tenant);
        $timezone = $this->timezone($tenant);
        $now = $at === null
            ? Carbon::now($timezone)
            : Carbon::parse($at)->setTimezone($timezone);

        if (! $config['enabled']) {
            return [
                'enabled' => false,
                'open' => true,
                'timezone' => $timezone,
                'now' => $now->toIso8601String(),
                'opens_at' => null,
                'closes_at' => null,
                'message' => 'Operating hours are not enforced for this workspace.',
            ];
        }

        $todayKey = strtolower($now->format('D'));
        $yesterdayKey = self::DAY_KEYS[(array_search($todayKey, self::DAY_KEYS, true) + 6) % 7];
        $today = $config['days'][$todayKey];
        $yesterday = $config['days'][$yesterdayKey];

        $openWindow = null;
        foreach ([[$todayKey, $today, $now], [$yesterdayKey, $yesterday, $now->copy()->subDay()]] as [$dayKey, $day, $ref]) {
            $window = $this->window($day, $ref);
            if ($window !== null && $now->gte($window['start']) && $now->lt($window['end'])) {
                $openWindow = ['day' => $dayKey, 'end' => $window['end']];
                break;
            }
        }

        if ($openWindow !== null) {
            return [
                'enabled' => true,
                'open' => true,
                'timezone' => $timezone,
                'now' => $now->toIso8601String(),
                'opens_at' => null,
                'closes_at' => $openWindow['end']->toIso8601String(),
                'message' => 'Open now · closes '.$openWindow['end']->format('H:i'),
            ];
        }

        $nextOpen = $this->nextOpening($config['days'], $now);

        return [
            'enabled' => true,
            'open' => false,
            'timezone' => $timezone,
            'now' => $now->toIso8601String(),
            'opens_at' => $nextOpen?->toIso8601String(),
            'closes_at' => null,
            'message' => $nextOpen === null
                ? 'Closed — no trading days configured.'
                : 'Closed · opens '.$nextOpen->format('D j M H:i'),
        ];
    }

    /**
     * @throws ValidationException when the POS is outside configured hours.
     */
    public function assertOpen(Tenant $tenant, string $action, ?User $actor = null, ?PosTerminal $terminal = null): void
    {
        $status = $this->status($tenant);
        if (! $status['enabled'] || $status['open']) {
            return;
        }

        $this->notifyBlocked($tenant, $action, $actor, $terminal, $status);

        throw ValidationException::withMessages([
            'operating_hours' => ['POS is closed — '.$status['message']],
        ]);
    }

    /**
     * @param  array<string, mixed>  $status
     */
    private function notifyBlocked(Tenant $tenant, string $action, ?User $actor, ?PosTerminal $terminal, array $status): void
    {
        try {
            $this->fraud->afterOperatingHoursBlock(
                $tenant,
                $action,
                $actor,
                $terminal,
                (string) ($status['message'] ?? 'POS is closed'),
            );
        } catch (\Throwable $exception) {
            report($exception);
        }

        $claimed = Cache::add(
            'pos-hours-notice:'.$tenant->id,
            now()->toIso8601String(),
            self::NOTIFY_THROTTLE_SECONDS,
        );
        if (! $claimed) {
            return;
        }

        $admins = User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $tenant->id)
                ->whereIn('roles.slug', self::ADMIN_ROLE_SLUGS))
            ->get();

        if ($admins->isEmpty()) {
            return;
        }

        $when = Carbon::now($status['timezone'])->format('D j M Y H:i');
        $who = $actor?->name ?? 'A staff member';
        $where = $terminal?->name ?? 'a terminal';

        $this->notifications->notify(
            $admins,
            'pos_hours',
            'POS access blocked outside operating hours',
            "{$who} tried to {$action} on {$where} at {$when}, but the POS is closed ({$status['message']}).",
            [
                'event' => 'operating_hours_blocked',
                'action' => $action,
                'terminal_id' => $terminal?->uuid,
                'attempted_at' => $when,
            ],
            $tenant->id,
        );
    }

    /**
     * @param  array{open: string, close: string, closed: bool}  $day
     * @return array{start: Carbon, end: Carbon}|null
     */
    private function window(array $day, Carbon $refDate): ?array
    {
        if ($day['closed'] || $day['open'] === $day['close']) {
            return null;
        }

        $start = $refDate->copy()->setTimeFromTimeString($day['open']);
        $end = $refDate->copy()->setTimeFromTimeString($day['close']);
        if ($end->lte($start)) {
            $end->addDay();
        }

        return ['start' => $start, 'end' => $end];
    }

    /**
     * @param  array<string, array{open: string, close: string, closed: bool}>  $days
     */
    private function nextOpening(array $days, Carbon $now): ?Carbon
    {
        for ($offset = 0; $offset <= 7; $offset++) {
            $ref = $now->copy()->addDays($offset)->startOfDay();
            $key = strtolower($ref->format('D'));
            $window = $this->window($days[$key], $ref);
            if ($window !== null && $window['start']->gt($now)) {
                return $window['start'];
            }
        }

        return null;
    }

    private function timezone(Tenant $tenant): string
    {
        $timezone = $tenant->timezone;

        return is_string($timezone) && in_array($timezone, \DateTimeZone::listIdentifiers(), true)
            ? $timezone
            : 'UTC';
    }

    private function normalizeTime(mixed $value): ?string
    {
        if (! is_string($value) || ! preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $value)) {
            return null;
        }

        return $value;
    }
}
