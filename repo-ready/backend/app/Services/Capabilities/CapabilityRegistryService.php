<?php

namespace App\Services\Capabilities;

use App\Models\BusinessCapability;
use App\Models\ConfigurationPackVersion;
use App\Services\Configuration\ConfigurationService;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class CapabilityRegistryService
{
    public function __construct(private readonly ConfigurationService $configuration) {}

    /**
     * @param array<int, array{slug: string, relationship: string}> $relations
     */
    public function syncRelations(BusinessCapability $capability, array $relations): void
    {
        $resolved = [];
        foreach ($relations as $relation) {
            $related = BusinessCapability::query()->where('slug', $relation['slug'])->first();
            if ($related === null || $related->is($capability)) {
                throw ValidationException::withMessages([
                    'relations' => ['Relations must reference another registered capability.'],
                ]);
            }

            $resolved[] = [
                'capability_id' => $capability->id,
                'related_capability_id' => $related->id,
                'relationship' => $relation['relationship'],
            ];
        }

        $graph = DB::table('capability_relations')
            ->where('relationship', 'requires')
            ->where('capability_id', '!=', $capability->id)
            ->get(['capability_id', 'related_capability_id'])
            ->groupBy('capability_id')
            ->map(fn ($items) => $items->pluck('related_capability_id')->all())
            ->all();

        foreach ($resolved as $relation) {
            if ($relation['relationship'] === 'requires') {
                $graph[$relation['capability_id']][] = $relation['related_capability_id'];
            }
        }

        if ($this->hasCycle($graph)) {
            throw ValidationException::withMessages([
                'relations' => ['Required capability relationships cannot contain a cycle.'],
            ]);
        }

        DB::transaction(function () use ($capability, $resolved): void {
            DB::table('capability_relations')->where('capability_id', $capability->id)->delete();
            foreach ($resolved as $relation) {
                DB::table('capability_relations')->insert([
                    ...$relation,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        });
    }

    public function assertPackCompatible(ConfigurationPackVersion $version): void
    {
        $version->loadMissing('capabilities');
        $declared = $version->capabilities->keyBy('id');
        $declaredIds = $declared->keys()->all();

        $relations = DB::table('capability_relations')
            ->whereIn('capability_id', $declaredIds)
            ->get(['capability_id', 'related_capability_id', 'relationship']);

        foreach ($relations as $relation) {
            $hasRelated = $declared->has($relation->related_capability_id);
            if ($relation->relationship === 'requires' && ! $hasRelated) {
                throw ValidationException::withMessages([
                    'capabilities' => ['Every capability dependency must be declared in the pack.'],
                ]);
            }
            if ($relation->relationship === 'conflicts' && $hasRelated) {
                throw ValidationException::withMessages([
                    'capabilities' => ['A pack cannot include conflicting capabilities.'],
                ]);
            }
        }

        foreach ($version->capabilities as $capability) {
            if ($capability->status !== 'active') {
                throw ValidationException::withMessages([
                    'capabilities' => ['Inactive capabilities cannot be published in a configuration pack.'],
                ]);
            }
        }

        $this->configuration->validateValues('activity', $version->configuration ?? []);
    }

    /**
     * @param array<int, array<int, int>> $graph
     */
    private function hasCycle(array $graph): bool
    {
        $visiting = [];
        $visited = [];

        $visit = function (int $node) use (&$visit, &$visiting, &$visited, $graph): bool {
            if (isset($visiting[$node])) {
                return true;
            }
            if (isset($visited[$node])) {
                return false;
            }

            $visiting[$node] = true;
            foreach ($graph[$node] ?? [] as $dependency) {
                if ($visit((int) $dependency)) {
                    return true;
                }
            }

            unset($visiting[$node]);
            $visited[$node] = true;

            return false;
        };

        foreach (array_keys($graph) as $node) {
            if ($visit((int) $node)) {
                return true;
            }
        }

        return false;
    }
}
