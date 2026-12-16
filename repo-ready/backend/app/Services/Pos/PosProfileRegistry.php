<?php

namespace App\Services\Pos;

use App\Models\IndustryCategory;
use App\Models\PosTerminal;
use Illuminate\Validation\ValidationException;

final class PosProfileRegistry
{
    public const PROFILES = [
        'general' => [
            'label' => 'General',
            'cart_mode' => 'retail',
            'required_context' => [],
        ],
        'retail' => [
            'label' => 'Retail / supermarket',
            'cart_mode' => 'retail',
            'required_context' => [],
        ],
        'restaurant' => [
            'label' => 'Restaurant / takeaway',
            'cart_mode' => 'table',
            'required_context' => ['table_reference'],
        ],
        'wholesale' => [
            'label' => 'Wholesale / distribution',
            'cart_mode' => 'sales_invoice',
            'required_context' => ['customer_reference', 'delivery_mode'],
        ],
        'salon' => [
            'label' => 'Salon / service',
            'cart_mode' => 'appointment',
            'required_context' => ['customer_reference', 'service_type'],
        ],
        'hardware' => [
            'label' => 'Hardware / measurement',
            'cart_mode' => 'retail',
            'required_context' => ['measurement_unit'],
        ],
        'pharmacy' => [
            'label' => 'Pharmacy',
            'cart_mode' => 'retail',
            'required_context' => ['dispensing_reference'],
        ],
        'hotel' => [
            'label' => 'Hotel / hospitality',
            'cart_mode' => 'table',
            'required_context' => ['room_or_booking_reference'],
        ],
        'fuel' => [
            'label' => 'Fuel / energy',
            'cart_mode' => 'retail',
            'required_context' => ['pump_or_meter_reference'],
        ],
    ];

    public function validateTerminalProfile(array $data): array
    {
        $profileKey = $data['profile_key'] ?? 'general';
        if (! array_key_exists($profileKey, self::PROFILES)) {
            throw ValidationException::withMessages([
                'profile_key' => ['Select a supported POS industry profile.'],
            ]);
        }

        $profile = self::PROFILES[$profileKey];
        $cartMode = $data['cart_mode'] ?? $profile['cart_mode'];
        if ($profileKey !== 'general' && $cartMode !== $profile['cart_mode']) {
            throw ValidationException::withMessages([
                'cart_mode' => ["The {$profile['label']} profile requires cart mode {$profile['cart_mode']}."],
            ]);
        }

        $settings = $data['profile_settings'] ?? [];
        if (! is_array($settings)) {
            throw ValidationException::withMessages([
                'profile_settings' => ['Profile settings must be a JSON object.'],
            ]);
        }

        return [
            'profile_key' => $profileKey,
            'cart_mode' => $cartMode,
            'profile_settings' => $settings,
        ];
    }

    /**
     * Resolve a category to the shared POS workflow that best fits it.
     * Fine-grained features remain category configuration recommendations.
     */
    public function forIndustryCategory(IndustryCategory $category): array
    {
        $family = $category->parent?->slug ?? $category->slug;
        $profileKey = match ($family) {
            'restaurants-food-service' => 'restaurant',
            'hotels-hospitality' => 'hotel',
            'wholesale-distribution' => 'wholesale',
            'beauty-salon-spa', 'professional-personal-services', 'laundry-cleaning' => 'salon',
            'hardware-construction' => 'hardware',
            'pharmacy-health-retail' => 'pharmacy',
            'fuel-energy-retail' => 'fuel',
            default => 'retail',
        };
        $profile = self::PROFILES[$profileKey];

        return [
            'profile_key' => $profileKey,
            'cart_mode' => $profile['cart_mode'],
        ];
    }

    public function validateSaleContext(PosTerminal $terminal, array $context): array
    {
        $profileKey = $terminal->profile_key ?: 'general';
        $profile = self::PROFILES[$profileKey] ?? self::PROFILES['general'];

        $requiredContext = $profile['required_context'];
        if ($profileKey === 'restaurant'
            && isset($context['order_type'])
            && $context['order_type'] !== 'Dine in') {
            $requiredContext = array_values(array_diff($requiredContext, ['table_reference']));
        }

        foreach ($requiredContext as $requiredKey) {
            if (! isset($context[$requiredKey]) || trim((string) $context[$requiredKey]) === '') {
                throw ValidationException::withMessages([
                    'profile_context' => ["{$requiredKey} is required for the {$profile['label']} POS profile."],
                ]);
            }
        }

        return [
            'profile_key' => $profileKey,
            'cart_mode' => $terminal->cart_mode ?: $profile['cart_mode'],
            'values' => $context,
        ];
    }
}
