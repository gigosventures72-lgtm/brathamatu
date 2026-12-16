<?php

namespace App\Services\Catalogue;

use App\Models\UnitOfMeasure;

final class UnitService
{
    public const DEFAULTS = [
        'piece' => ['Piece', 'count', 1, true],
        'pack' => ['Pack', 'count', 1, false],
        'box' => ['Box', 'count', 1, false],
        'carton' => ['Carton', 'count', 1, false],
        'kg' => ['Kilogram', 'weight', 1, true],
        'g' => ['Gram', 'weight', 0.001, false],
        'litre' => ['Litre', 'volume', 1, true],
        'ml' => ['Millilitre', 'volume', 0.001, false],
        'metre' => ['Metre', 'length', 1, true],
        'roll' => ['Roll', 'length', 1, false],
    ];

    /**
     * Human-readable explanations shown alongside each unit so staff can
     * tell counted items, weights, volumes, lengths and packaging apart.
     *
     * @var array<string, array{description: string, example: string|null}>
     */
    private const DESCRIPTIONS = [
        'piece' => ['description' => 'One individual item, counted one at a time. Use for anything sold or stocked as a single unit, such as a bottle, pen, packet or piece of hardware.', 'example' => 'a single bottle, pen or packet'],
        'pack' => ['description' => 'A predefined collection of individual items sold together. Stock is still tracked in pieces unless you record the pack as its own base unit.', 'example' => 'a 6-piece pack of eggs'],
        'box' => ['description' => 'A predefined packaging quantity, usually containing several pieces or packs. Convert it to the base unit with a conversion factor.', 'example' => 'a box of 24 cans'],
        'carton' => ['description' => 'A larger packaging quantity, usually containing multiple boxes or packs. Common for wholesale and bulk purchasing.', 'example' => 'a carton of 10 boxes'],
        'kg' => ['description' => 'Weight measured in kilograms. Stock is counted and tracked by weight rather than by item count.', 'example' => '2 kg of maize flour'],
        'g' => ['description' => 'Weight measured in grams, used for smaller or more precise quantities such as spices and chemicals.', 'example' => '500 g of sugar'],
        'litre' => ['description' => 'Liquid volume measured in litres. Stock is counted and tracked by volume rather than by container count.', 'example' => '1 L cooking oil'],
        'ml' => ['description' => 'Smaller liquid volume measured in millilitres, used for syrups, chemicals and small drinks.', 'example' => '500 ml soda'],
        'metre' => ['description' => 'Length measured in metres. Stock is counted and tracked by length rather than by item count.', 'example' => '3 m of hose pipe'],
        'roll' => ['description' => 'Length sold as one continuous roll. Each roll is a single countable unit; add a conversion if you also sell by the metre.', 'example' => 'a roll of fencing wire'],
    ];

    /**
     * @var array<string, string>
     */
    private const DIMENSION_LABELS = [
        'count' => 'Counted items',
        'weight' => 'Weight',
        'volume' => 'Volume',
        'length' => 'Length',
        'other' => 'Other',
    ];

    /**
     * Describe a unit for display: what it measures, an example where known,
     * and whether it is a base (stock-keeping) or derived unit.
     *
     * @return array{description: string, example: string|null, dimension_label: string, kind: string}
     */
    public function describe(string $code, string $name, string $dimension, bool $isBase): array
    {
        $known = self::DESCRIPTIONS[$code] ?? null;
        $description = $known['description'] ?? match ($dimension) {
            'weight' => "Measured by weight in {$name}.",
            'volume' => "Measured by volume in {$name}.",
            'length' => "Measured by length in {$name}.",
            'count' => 'Counted in individual units.',
            default => 'Custom unit of measure.',
        };

        return [
            'description' => $description,
            'example' => $known['example'] ?? null,
            'dimension_label' => self::DIMENSION_LABELS[$dimension] ?? 'Other',
            'kind' => $isBase ? 'base' : 'derived',
        ];
    }

    /**
     * Describe a persisted unit, preferring any tenant-supplied
     * description or example over the built-in catalogue text.
     *
     * @return array{description: string, example: string|null, dimension_label: string, kind: string}
     */
    public function describeRecord(UnitOfMeasure $unit): array
    {
        $info = $this->describe($unit->code, $unit->name, $unit->dimension, (bool) $unit->is_base);

        if ($unit->description !== null && trim($unit->description) !== '') {
            $info['description'] = trim($unit->description);
        }
        if ($unit->example !== null && trim($unit->example) !== '') {
            $info['example'] = trim($unit->example);
        }

        return $info;
    }

    public function ensure(int $tenantId, string $code): UnitOfMeasure
    {
        $code = $this->normaliseCode($code) ?: 'piece';

        $existing = UnitOfMeasure::query()
            ->where('tenant_id', $tenantId)
            ->where('code', $code)
            ->first();

        if ($existing !== null) {
            return $existing;
        }

        [$name, $dimension, $factor, $isBase] = self::DEFAULTS[$code]
            ?? [ucfirst(str_replace('_', ' ', $code)), 'count', 1, false];

        return UnitOfMeasure::create([
            'tenant_id' => $tenantId,
            'code' => $code,
            'name' => $name,
            'dimension' => $dimension,
            'factor_to_base' => $factor,
            'is_base' => $isBase,
            'status' => 'active',
        ]);
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function directory(int $tenantId): array
    {
        $custom = UnitOfMeasure::query()
            ->where('tenant_id', $tenantId)
            ->orderBy('name')
            ->get();

        $units = [];

        foreach (self::DEFAULTS as $code => [$name, $dimension, $factor, $isBase]) {
            $record = $custom->firstWhere('code', $code);
            $unitName = $record?->name ?? $name;
            $unitDimension = $record?->dimension ?? $dimension;
            $unitIsBase = (bool) ($record?->is_base ?? $isBase);
            $units[] = [
                'id' => $record?->uuid,
                'code' => $code,
                'name' => $unitName,
                'dimension' => $unitDimension,
                'factor_to_base' => (float) ($record?->factor_to_base ?? $factor),
                'is_base' => $unitIsBase,
                'custom' => $record !== null,
                ...($record !== null
                    ? $this->describeRecord($record)
                    : $this->describe($code, $unitName, $unitDimension, $unitIsBase)),
            ];
        }

        foreach ($custom as $record) {
            if (array_key_exists($record->code, self::DEFAULTS)) {
                continue;
            }
            $units[] = [
                'id' => $record->uuid,
                'code' => $record->code,
                'name' => $record->name,
                'dimension' => $record->dimension,
                'factor_to_base' => (float) $record->factor_to_base,
                'is_base' => (bool) $record->is_base,
                'custom' => true,
                ...$this->describeRecord($record),
            ];
        }

        return $units;
    }

    public function normaliseCode(string $code): string
    {
        $code = strtolower(trim($code));

        return trim((string) preg_replace('/[^a-z0-9]+/', '_', $code), '_');
    }
}
