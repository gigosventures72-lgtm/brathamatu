<?php

namespace App\Services\Configuration;

final class ConfigurationRiskPolicy
{
    private const SENSITIVE_PREFIXES = [
        'tax.',
        'price.',
        'pricing.',
        'cost.',
        'inventory.valuation',
        'inventory.adjust',
        'inventory.writeoff',
        'stock.adjust',
        'stock.writeoff',
        'stock.write-off',
        'recipe.',
        'payment.',
        'payments.',
        'settlement.',
        'credit.',
        'refund.',
        'permissions.',
        'regulated.',
        'regulatory.',
        'offline.financial',
        'offline.payment',
        'payout.',
        'compensation.',
    ];

    public function isSensitive(string $key): bool
    {
        foreach (self::SENSITIVE_PREFIXES as $prefix) {
            if (str_starts_with(strtolower($key), $prefix)) {
                return true;
            }
        }

        return false;
    }
}
