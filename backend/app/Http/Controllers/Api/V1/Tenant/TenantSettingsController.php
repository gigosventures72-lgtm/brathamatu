<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Models\Marketing\CmsBanner;
use App\Models\Tenant;
use App\Models\TenantPaymentSetting;
use App\Models\TenantSetting;
use App\Services\Audit\AuditLogger;
use App\Services\Pos\PosOperatingHours;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class TenantSettingsController extends Controller
{
    private const BRANDING_KEY = 'documents.branding';

    private const ETIMS_KEY = 'pos.etims';

    private const POS_DEVICES_KEY = 'pos.devices';

    public function showBranding(Request $request, Tenant $tenant): JsonResponse
    {
        $this->authorize('view', $tenant);

        return ApiResponse::success($this->brandingPayload($tenant));
    }

    public function updateBranding(Request $request, Tenant $tenant, AuditLogger $audit): JsonResponse
    {
        $this->authorize('update', $tenant);

        $data = $request->validate([
            'receipt_title' => ['required', 'string', 'min:2', 'max:160'],
            'header_text' => ['nullable', 'string', 'max:160'],
            'footer_text' => ['nullable', 'string', 'max:300'],
            'primary_color' => ['required', 'regex:/^#[0-9A-Fa-f]{6}$/'],
        ]);

        $setting = $this->brandingSetting($tenant);
        $before = $setting->value ?? [];
        $value = [
            'receipt_title' => trim($data['receipt_title']),
            'header_text' => trim((string) ($data['header_text'] ?? '')),
            'footer_text' => trim((string) ($data['footer_text'] ?? '')),
            'primary_color' => strtoupper($data['primary_color']),
            'logo_path' => $before['logo_path'] ?? null,
        ];

        $setting->value = $value;
        $setting->save();
        $audit->log(
            'tenant.branding.updated',
            $setting,
            null,
            array_intersect_key($before, array_flip(['receipt_title', 'header_text', 'footer_text', 'primary_color'])),
            array_intersect_key($value, array_flip(['receipt_title', 'header_text', 'footer_text', 'primary_color'])),
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success($this->brandingPayload($tenant));
    }

    public function uploadLogo(Request $request, Tenant $tenant, AuditLogger $audit): JsonResponse
    {
        $this->authorize('update', $tenant);

        $data = $request->validate([
            'logo' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
        ]);

        $setting = $this->brandingSetting($tenant);
        $value = $setting->value ?? [];
        $oldPath = $value['logo_path'] ?? null;
        $path = $data['logo']->storePublicly('tenants/'.$tenant->uuid.'/branding', 'public');
        $value['logo_path'] = $path;
        $setting->value = $value;
        $setting->save();

        $this->deleteTenantLogo($tenant, $oldPath);
        $audit->log(
            'tenant.branding.logo.updated',
            $setting,
            null,
            ['logo_configured' => is_string($oldPath) && $oldPath !== ''],
            ['logo_configured' => true],
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success($this->brandingPayload($tenant));
    }

    public function deleteLogo(Request $request, Tenant $tenant, AuditLogger $audit): JsonResponse
    {
        $this->authorize('update', $tenant);

        $setting = $this->brandingSetting($tenant);
        $value = $setting->value ?? [];
        $oldPath = $value['logo_path'] ?? null;
        unset($value['logo_path']);
        $setting->value = $value;
        $setting->save();

        $this->deleteTenantLogo($tenant, $oldPath);
        $audit->log(
            'tenant.branding.logo.removed',
            $setting,
            null,
            ['logo_configured' => is_string($oldPath) && $oldPath !== ''],
            ['logo_configured' => false],
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success($this->brandingPayload($tenant));
    }

    public function logo(Tenant $tenant)
    {
        $path = $this->brandingSetting($tenant)->value['logo_path'] ?? null;
        $prefix = 'tenants/'.$tenant->uuid.'/branding/';
        $disk = Storage::disk('public');

        abort_unless(is_string($path) && str_starts_with($path, $prefix) && $disk->exists($path), 404);

        return $disk->response($path, basename($path), [
            'Cache-Control' => 'public, max-age=3600',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function showMpesa(Request $request, Tenant $tenant): JsonResponse
    {
        $this->authorize('view', $tenant);

        return ApiResponse::success($this->mpesaPayload(
            TenantPaymentSetting::query()->where('tenant_id', $tenant->id)->first(),
        ));
    }

    public function updateMpesa(Request $request, Tenant $tenant, AuditLogger $audit): JsonResponse
    {
        $this->authorize('update', $tenant);

        $existing = TenantPaymentSetting::query()->where('tenant_id', $tenant->id)->first();
        $secretRule = $existing === null ? 'required' : 'nullable';
        $data = $request->validate([
            'environment' => ['required', Rule::in(['sandbox', 'production'])],
            'shortcode' => ['required', 'string', 'regex:/^[0-9]{5,12}$/'],
            'transaction_type' => ['required', Rule::in(['CustomerPayBillOnline', 'CustomerBuyGoodsOnline'])],
            'consumer_key' => [$secretRule, 'string', 'max:255'],
            'consumer_secret' => [$secretRule, 'string', 'max:255'],
            'passkey' => [$secretRule, 'string', 'max:500'],
            'account_reference' => ['nullable', 'string', 'max:50'],
        ]);

        $credentials = $existing?->credentials ?? [];
        foreach (['consumer_key', 'consumer_secret', 'passkey'] as $field) {
            if (isset($data[$field]) && trim($data[$field]) !== '') {
                $credentials[$field] = trim($data[$field]);
            }
        }

        $accountReference = trim((string) ($data['account_reference'] ?? ''));
        if ($accountReference !== '') {
            $credentials['account_reference'] = $accountReference;
        } else {
            unset($credentials['account_reference']);
        }

        foreach (['consumer_key', 'consumer_secret', 'passkey'] as $field) {
            if (! isset($credentials[$field]) || trim((string) $credentials[$field]) === '') {
                throw ValidationException::withMessages([
                    $field => ['Enter this credential before saving the STK configuration.'],
                ]);
            }
        }

        $setting = TenantPaymentSetting::query()->updateOrCreate(
            ['tenant_id' => $tenant->id],
            [
                'environment' => $data['environment'],
                'shortcode' => $data['shortcode'],
                'transaction_type' => $data['transaction_type'],
                'credentials' => $credentials,
                'updated_by' => $request->user()->id,
            ],
        );

        $audit->log(
            'tenant.payment.mpesa.updated',
            $setting,
            null,
            ['configured' => $existing !== null],
            [
                'configured' => true,
                'environment' => $setting->environment,
                'shortcode' => $setting->shortcode,
                'transaction_type' => $setting->transaction_type,
            ],
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success($this->mpesaPayload($setting));
    }

    public function deleteMpesa(Request $request, Tenant $tenant, AuditLogger $audit): JsonResponse
    {
        $this->authorize('update', $tenant);

        $setting = TenantPaymentSetting::query()->where('tenant_id', $tenant->id)->first();
        if ($setting !== null) {
            $audit->log(
                'tenant.payment.mpesa.removed',
                $setting,
                null,
                ['configured' => true],
                ['configured' => false],
                $tenant->id,
                $request->user()->id,
            );
            $setting->delete();
        }

        return ApiResponse::success($this->mpesaPayload(null));
    }

    public function showEtims(Request $request, Tenant $tenant): JsonResponse
    {
        $this->authorize('view', $tenant);

        return ApiResponse::success($this->etimsPayload($tenant));
    }

    public function updateEtims(Request $request, Tenant $tenant, AuditLogger $audit): JsonResponse
    {
        $this->authorize('update', $tenant);

        $data = $request->validate([
            'enabled' => ['required', 'boolean'],
            'kra_pin' => ['nullable', 'string', 'regex:/^[A-Za-z]\d{9}[A-Za-z]$/', 'max:20'],
            'branch_id' => ['nullable', 'string', 'max:60'],
            'device_serial' => ['nullable', 'string', 'max:120'],
        ]);

        if ($data['enabled'] && blank($data['kra_pin'] ?? null)) {
            throw ValidationException::withMessages([
                'kra_pin' => ['Enter your KRA PIN before enabling eTIMS receipts.'],
            ]);
        }

        $value = [
            'enabled' => (bool) $data['enabled'],
            'kra_pin' => mb_strtoupper(trim((string) ($data['kra_pin'] ?? ''))),
            'branch_id' => trim((string) ($data['branch_id'] ?? '')),
            'device_serial' => trim((string) ($data['device_serial'] ?? '')),
        ];

        $setting = TenantSetting::query()->firstOrNew([
            'tenant_id' => $tenant->id,
            'key' => self::ETIMS_KEY,
        ]);
        $before = $setting->value ?? [];
        $setting->value = $value;
        $setting->save();

        $audit->log(
            'tenant.etims.updated',
            $setting,
            null,
            $before ?: null,
            $value,
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success($this->etimsPayload($tenant));
    }

    /**
     * @return array<string, mixed>
     */
    private function etimsPayload(Tenant $tenant): array
    {
        $value = TenantSetting::query()
            ->where('tenant_id', $tenant->id)
            ->where('key', self::ETIMS_KEY)
            ->first()?->value ?? [];

        return [
            'enabled' => (bool) ($value['enabled'] ?? false),
            'kra_pin' => $value['kra_pin'] ?? '',
            'branch_id' => $value['branch_id'] ?? '',
            'device_serial' => $value['device_serial'] ?? '',
        ];
    }

    public function showOperatingHours(Tenant $tenant, PosOperatingHours $hours): JsonResponse
    {
        $this->authorize('view', $tenant);

        return ApiResponse::success($this->operatingHoursPayload($tenant, $hours));
    }

    public function updateOperatingHours(
        Request $request,
        Tenant $tenant,
        PosOperatingHours $hours,
        AuditLogger $audit,
    ): JsonResponse {
        $this->authorize('update', $tenant);

        $data = $request->validate([
            'enabled' => ['required', 'boolean'],
            'days' => ['required', 'array'],
            'days.*.open' => ['required', 'date_format:H:i'],
            'days.*.close' => ['required', 'date_format:H:i'],
            'days.*.closed' => ['required', 'boolean'],
        ]);

        $days = [];
        foreach (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as $key) {
            $day = $data['days'][$key] ?? null;
            if (! is_array($day)) {
                throw ValidationException::withMessages([
                    'days' => ['Every weekday needs an opening and closing time.'],
                ]);
            }
            $days[$key] = [
                'open' => $day['open'],
                'close' => $day['close'],
                'closed' => (bool) $day['closed'],
            ];
        }

        if ($data['enabled'] && ! collect($days)->contains(fn ($day) => ! $day['closed'])) {
            throw ValidationException::withMessages([
                'days' => ['Enable at least one trading day, or turn operating hours off.'],
            ]);
        }

        $value = ['enabled' => (bool) $data['enabled'], 'days' => $days];
        $setting = TenantSetting::query()->firstOrNew([
            'tenant_id' => $tenant->id,
            'key' => PosOperatingHours::SETTING_KEY,
        ]);
        $before = $setting->value ?? [];
        $setting->value = $value;
        $setting->save();

        $audit->log(
            'tenant.pos.operating_hours.updated',
            $setting,
            null,
            $before ?: null,
            $value,
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success($this->operatingHoursPayload($tenant, $hours));
    }

    public function showPosDevices(Request $request, Tenant $tenant): JsonResponse
    {
        $this->authorize('view', $tenant);

        return ApiResponse::success($this->posDevicesPayload($tenant));
    }

    public function updatePosDevices(Request $request, Tenant $tenant, AuditLogger $audit): JsonResponse
    {
        $this->authorize('update', $tenant);

        $data = $request->validate([
            'printer.mode' => ['sometimes', 'string', 'in:auto,browser,system,none'],
            'printer.device_name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'printer.paper_width_mm' => ['sometimes', 'integer', 'in:58,80'],
            'printer.auto_print' => ['sometimes', 'boolean'],
            'printer.copies' => ['sometimes', 'integer', 'min:1', 'max:3'],
            'scanner.mode' => ['sometimes', 'string', 'in:auto,keyboard-wedge,camera'],
            'scanner.suffix' => ['sometimes', 'string', 'max:10'],
            'scanner.phone_enabled' => ['sometimes', 'boolean'],
        ]);

        $before = $this->posDevicesPayload($tenant);
        $value = [
            'printer' => array_merge($before['printer'], $data['printer'] ?? []),
            'scanner' => array_merge($before['scanner'], $data['scanner'] ?? []),
        ];
        $value['printer']['device_name'] = trim((string) ($value['printer']['device_name'] ?? ''));
        $value['printer']['auto_print'] = (bool) $value['printer']['auto_print'];
        $value['printer']['copies'] = (int) $value['printer']['copies'];
        $value['printer']['paper_width_mm'] = (int) $value['printer']['paper_width_mm'];
        $value['scanner']['phone_enabled'] = (bool) ($value['scanner']['phone_enabled'] ?? false);

        $setting = TenantSetting::query()->firstOrNew([
            'tenant_id' => $tenant->id,
            'key' => self::POS_DEVICES_KEY,
        ]);
        $setting->value = $value;
        $setting->save();

        $audit->log(
            'tenant.pos.devices.updated',
            $setting,
            null,
            $before,
            $value,
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success($this->posDevicesPayload($tenant));
    }

    /**
     * @return array{printer: array<string, mixed>, scanner: array<string, mixed>}
     */
    private function posDevicesPayload(Tenant $tenant): array
    {
        $value = TenantSetting::query()
            ->where('tenant_id', $tenant->id)
            ->where('key', self::POS_DEVICES_KEY)
            ->first()?->value ?? [];

        $printer = is_array($value['printer'] ?? null) ? $value['printer'] : [];
        $scanner = is_array($value['scanner'] ?? null) ? $value['scanner'] : [];

        return [
            'printer' => [
                'mode' => in_array($printer['mode'] ?? null, ['auto', 'browser', 'system', 'none'], true)
                    ? $printer['mode']
                    : 'auto',
                'device_name' => (string) ($printer['device_name'] ?? ''),
                'paper_width_mm' => in_array($printer['paper_width_mm'] ?? null, [58, 80], true)
                    ? (int) $printer['paper_width_mm']
                    : 80,
                'auto_print' => (bool) ($printer['auto_print'] ?? true),
                'copies' => max(1, min(3, (int) ($printer['copies'] ?? 1))),
            ],
            'scanner' => [
                'mode' => in_array($scanner['mode'] ?? null, ['auto', 'keyboard-wedge', 'camera'], true)
                    ? $scanner['mode']
                    : 'auto',
                'suffix' => (string) ($scanner['suffix'] ?? 'Enter'),
                'phone_enabled' => (bool) ($scanner['phone_enabled'] ?? false),
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function operatingHoursPayload(Tenant $tenant, PosOperatingHours $hours): array
    {
        $config = $hours->config($tenant);

        return [
            'enabled' => $config['enabled'],
            'timezone' => $hours->status($tenant)['timezone'],
            'days' => $config['days'],
            'status' => $hours->status($tenant),
        ];
    }

    private function brandingSetting(Tenant $tenant): TenantSetting
    {
        return TenantSetting::query()->firstOrNew([
            'tenant_id' => $tenant->id,
            'key' => self::BRANDING_KEY,
        ]);
    }

    private function brandingPayload(Tenant $tenant): array
    {
        $value = $this->brandingSetting($tenant)->value ?? [];

        return [
            'receipt_title' => $value['receipt_title'] ?? $tenant->name,
            'header_text' => $value['header_text'] ?? '',
            'footer_text' => $value['footer_text'] ?? '',
            'primary_color' => $value['primary_color'] ?? '#1F2937',
            'logo_url' => ! empty($value['logo_path'])
                ? '/api/v1/public/tenants/'.$tenant->uuid.'/branding/logo'
                : null,
            'business_phone' => $tenant->phone ?? '',
            'business_email' => $tenant->email ?? '',
            'business_address' => $tenant->address ?? '',
            'advertisement' => $this->posAdvertisementPayload(),
            'etims' => $this->etimsPayload($tenant),
        ];
    }

    /**
     * @return array{title: string, body: ?string, image_url: ?string, link_url: ?string}|null
     */
    private function posAdvertisementPayload(): ?array
    {
        $banner = CmsBanner::query()
            ->with('asset')
            ->active()
            ->where('key', 'pos_receipt')
            ->orderByDesc('starts_at')
            ->first();

        if ($banner === null) {
            return null;
        }

        return [
            'title' => $banner->title,
            'body' => $banner->body,
            'image_url' => $banner->asset?->publicUrl(),
            'link_url' => $banner->link_url,
        ];
    }

    private function mpesaPayload(?TenantPaymentSetting $setting): array
    {
        $credentials = $setting?->credentials ?? [];

        return [
            'configured' => $setting !== null,
            'environment' => $setting?->environment ?? 'sandbox',
            'shortcode' => $setting?->shortcode ?? '',
            'transaction_type' => $setting?->transaction_type ?? 'CustomerPayBillOnline',
            'credentials_configured' => [
                'consumer_key' => filled($credentials['consumer_key'] ?? null),
                'consumer_secret' => filled($credentials['consumer_secret'] ?? null),
                'passkey' => filled($credentials['passkey'] ?? null),
            ],
            'account_reference' => $credentials['account_reference'] ?? '',
            'checkout_mode' => $setting?->environment === 'production' ? 'production' : 'sandbox',
        ];
    }

    private function deleteTenantLogo(Tenant $tenant, mixed $path): void
    {
        $prefix = 'tenants/'.$tenant->uuid.'/branding/';
        if (is_string($path) && str_starts_with($path, $prefix)) {
            Storage::disk('public')->delete($path);
        }
    }
}
