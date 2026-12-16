<?php

namespace App\Services\Pos;

use App\Models\PosCustomer;
use App\Models\PosLoyaltyEntry;
use App\Models\PosSale;
use App\Models\Tenant;
use App\Models\TenantSetting;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Tenant-configurable loyalty points programme. Only customers enrolled in
 * the reward scheme (reward_member) earn or redeem points. Every movement is
 * written to pos_loyalty_entries and mirrored onto pos_customers.points_balance
 * inside the caller's transaction, so balances can never drift from the ledger.
 */
final class LoyaltyService
{
    public const SETTING_KEY = 'pos.loyalty';

    private const DEFAULTS = [
        'enabled' => false,
        'earn_amount' => 100.0,
        'point_value' => 1.0,
        'min_redeem_points' => 10,
    ];

    /** @return array{enabled: bool, earn_amount: float, point_value: float, min_redeem_points: int} */
    public function config(Tenant $tenant): array
    {
        $value = TenantSetting::query()
            ->where('tenant_id', $tenant->id)
            ->where('key', self::SETTING_KEY)
            ->first()?->value ?? [];

        return [
            'enabled' => (bool) ($value['enabled'] ?? self::DEFAULTS['enabled']),
            'earn_amount' => (float) ($value['earn_amount'] ?? self::DEFAULTS['earn_amount']),
            'point_value' => (float) ($value['point_value'] ?? self::DEFAULTS['point_value']),
            'min_redeem_points' => (int) ($value['min_redeem_points'] ?? self::DEFAULTS['min_redeem_points']),
        ];
    }

    /**
     * @param  array{enabled?: bool, earn_amount?: float|int|string, point_value?: float|int|string, min_redeem_points?: int|string}  $data
     * @return array{enabled: bool, earn_amount: float, point_value: float, min_redeem_points: int}
     */
    public function updateConfig(Tenant $tenant, array $data): array
    {
        $value = [
            'enabled' => (bool) ($data['enabled'] ?? false),
            'earn_amount' => round((float) ($data['earn_amount'] ?? self::DEFAULTS['earn_amount']), 2),
            'point_value' => round((float) ($data['point_value'] ?? self::DEFAULTS['point_value']), 2),
            'min_redeem_points' => max(1, (int) ($data['min_redeem_points'] ?? self::DEFAULTS['min_redeem_points'])),
        ];

        $setting = TenantSetting::query()->firstOrNew([
            'tenant_id' => $tenant->id,
            'key' => self::SETTING_KEY,
        ]);
        $setting->value = $value;
        $setting->save();

        return $this->config($tenant);
    }

    /**
     * Points a member would earn on a payable amount, or 0 when the programme
     * is off or the customer is not enrolled.
     */
    public function pointsForAmount(Tenant $tenant, float $amount, ?PosCustomer $customer): int
    {
        $config = $this->config($tenant);
        if (! $config['enabled'] || $customer === null || ! $customer->reward_member) {
            return 0;
        }

        return (int) floor($amount / max(0.01, $config['earn_amount']));
    }

    /**
     * Cash value of a points redemption, after validating eligibility.
     *
     * @return array{points: int, discount: float}
     */
    public function quoteRedemption(Tenant $tenant, ?PosCustomer $customer, int $points): array
    {
        $config = $this->config($tenant);

        if ($points <= 0) {
            throw ValidationException::withMessages(['loyalty_redeem_points' => ['Enter the number of points to redeem.']]);
        }
        if (! $config['enabled']) {
            throw ValidationException::withMessages(['loyalty_redeem_points' => ['The loyalty programme is not enabled for this business.']]);
        }
        if ($customer === null || ! $customer->reward_member) {
            throw ValidationException::withMessages(['loyalty_redeem_points' => ['Only reward-scheme members can redeem points. Enrol the customer first.']]);
        }
        if ($points < $config['min_redeem_points']) {
            throw ValidationException::withMessages(['loyalty_redeem_points' => ["The minimum redemption is {$config['min_redeem_points']} points."]]);
        }
        if ($points > (int) $customer->points_balance) {
            throw ValidationException::withMessages(['loyalty_redeem_points' => ["This customer only has {$customer->points_balance} points."]]);
        }

        return [
            'points' => $points,
            'discount' => round($points * $config['point_value'], 2),
        ];
    }

    /**
     * Record the points spend for a sale inside the sale transaction.
     * Re-validates the balance under a row lock so concurrent sales cannot
     * overdraw the member.
     */
    public function applyRedemption(Tenant $tenant, PosCustomer $customer, int $points, PosSale $sale, User $user): void
    {
        $locked = $this->lockCustomer($customer);
        if ($points > (int) $locked->points_balance) {
            throw ValidationException::withMessages(['loyalty_redeem_points' => ['This customer no longer has enough points. Reload and try again.']]);
        }

        $this->writeEntry($tenant, $locked, 'redeem', -$points, $sale, $user, 'Redeemed at checkout');
    }

    /** Record earned points for a completed sale inside its transaction. */
    public function applyEarn(Tenant $tenant, PosCustomer $customer, int $points, PosSale $sale, User $user): void
    {
        if ($points <= 0) {
            return;
        }

        $locked = $this->lockCustomer($customer);
        $this->writeEntry($tenant, $locked, 'earn', $points, $sale, $user, 'Points earned on sale');
    }

    /**
     * Reverse every loyalty movement attached to a voided sale: earned points
     * are clawed back and redeemed points are refunded to the member.
     */
    public function reverseSale(Tenant $tenant, PosSale $sale, User $user): void
    {
        $entries = PosLoyaltyEntry::query()
            ->where('tenant_id', $tenant->id)
            ->where('sale_id', $sale->id)
            ->where('type', '!=', 'reversal')
            ->get();

        foreach ($entries as $entry) {
            $locked = $this->lockCustomer($entry->customer);
            $reversed = -$entry->points;
            $newBalance = (int) $locked->points_balance + $reversed;
            if ($newBalance < 0) {
                // A clawback can exceed the remaining balance (points already
                // spent elsewhere) — floor at zero rather than block the void.
                $reversed = -(int) $locked->points_balance;
                $newBalance = 0;
            }
            $locked->points_balance = $newBalance;
            $locked->save();

            PosLoyaltyEntry::create([
                'tenant_id' => $tenant->id,
                'customer_id' => $locked->id,
                'sale_id' => $sale->id,
                'type' => 'reversal',
                'points' => $reversed,
                'balance_after' => $newBalance,
                'note' => "Reversal of {$entry->type} entry after sale void",
                'created_by' => $user->id,
            ]);
        }
    }

    /** Manual points adjustment by a manager. Balance may never go negative. */
    public function adjust(Tenant $tenant, PosCustomer $customer, int $points, ?string $note, User $user): array
    {
        if ($points === 0) {
            throw ValidationException::withMessages(['points' => ['Enter a non-zero points adjustment.']]);
        }

        return DB::transaction(function () use ($tenant, $customer, $points, $note, $user): array {
            $locked = $this->lockCustomer($customer);
            $newBalance = (int) $locked->points_balance + $points;
            if ($newBalance < 0) {
                throw ValidationException::withMessages(['points' => ["This would take the balance below zero ({$locked->points_balance} points available)."]]);
            }

            $this->writeEntry(
                $tenant,
                $locked,
                $points > 0 ? 'adjust_credit' : 'adjust_debit',
                $points,
                null,
                $user,
                $note !== null && $note !== '' ? $note : 'Manual adjustment',
            );

            return $this->entryPayload(
                PosLoyaltyEntry::query()->where('tenant_id', $tenant->id)->latest('id')->firstOrFail(),
            );
        });
    }

    /** @return array<string, mixed> */
    public function overview(Tenant $tenant): array
    {
        $config = $this->config($tenant);
        $totals = PosLoyaltyEntry::query()
            ->where('tenant_id', $tenant->id)
            ->where('type', '!=', 'reversal')
            ->selectRaw('type, COALESCE(SUM(ABS(points)),0) as total')
            ->groupBy('type')
            ->pluck('total', 'type');

        $outstanding = (int) PosCustomer::query()
            ->where('tenant_id', $tenant->id)
            ->sum('points_balance');

        return [
            'config' => $config,
            'stats' => [
                'members' => PosCustomer::query()->where('tenant_id', $tenant->id)->where('reward_member', true)->count(),
                'points_issued' => (int) ($totals['earn'] ?? 0) + (int) ($totals['adjust_credit'] ?? 0),
                'points_redeemed' => (int) ($totals['redeem'] ?? 0) + (int) ($totals['adjust_debit'] ?? 0),
                'points_outstanding' => $outstanding,
                'outstanding_value' => round($outstanding * $config['point_value'], 2),
            ],
        ];
    }

    /** @return array<int, array<string, mixed>> */
    public function entries(Tenant $tenant, PosCustomer $customer, int $limit = 50): array
    {
        return PosLoyaltyEntry::query()
            ->where('tenant_id', $tenant->id)
            ->where('customer_id', $customer->id)
            ->with(['sale', 'actor'])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit($limit)
            ->get()
            ->map(fn (PosLoyaltyEntry $entry) => $this->entryPayload($entry))
            ->all();
    }

    /** @return array<string, mixed> */
    public function entryPayload(PosLoyaltyEntry $entry): array
    {
        return [
            'id' => $entry->uuid,
            'type' => $entry->type,
            'points' => (int) $entry->points,
            'balance_after' => (int) $entry->balance_after,
            'note' => $entry->note,
            'sale_id' => $entry->sale?->uuid,
            'sale_reference' => $entry->sale?->reference,
            'created_by' => $entry->actor?->name,
            'created_at' => $entry->created_at?->toIso8601String(),
        ];
    }

    private function lockCustomer(PosCustomer $customer): PosCustomer
    {
        return PosCustomer::query()->whereKey($customer->id)->lockForUpdate()->firstOrFail();
    }

    private function writeEntry(
        Tenant $tenant,
        PosCustomer $customer,
        string $type,
        int $points,
        ?PosSale $sale,
        User $user,
        ?string $note,
    ): void {
        $newBalance = (int) $customer->points_balance + $points;
        if ($newBalance < 0) {
            throw ValidationException::withMessages(['points' => ['Insufficient points balance.']]);
        }

        $customer->points_balance = $newBalance;
        $customer->save();

        PosLoyaltyEntry::create([
            'tenant_id' => $tenant->id,
            'customer_id' => $customer->id,
            'sale_id' => $sale?->id,
            'type' => $type,
            'points' => $points,
            'balance_after' => $newBalance,
            'note' => $note,
            'created_by' => $user->id,
        ]);
    }
}
