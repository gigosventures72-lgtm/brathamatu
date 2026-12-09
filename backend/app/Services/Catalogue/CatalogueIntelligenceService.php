<?php

namespace App\Services\Catalogue;

use App\Models\CatalogueClassificationSignal;
use App\Models\CatalogueRecommendation;
use App\Models\Product;
use App\Models\Tenant;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class CatalogueIntelligenceService
{
    public function analyze(Tenant $tenant, ?Product $product, int $actorId): array
    {
        $query = Product::query()
            ->where('tenant_id', $tenant->id)
            ->with(['category', 'variants.barcodes']);

        $products = $product === null
            ? $query->where('status', 'active')->orderBy('name')->limit(500)->get()
            : $query->whereKey($product->id)->get();

        $createdSignals = 0;
        $createdRecommendations = 0;

        foreach ($products as $item) {
            [$signals, $recommendations] = $this->analyzeProduct($tenant, $item);

            foreach ($signals as $signal) {
                CatalogueClassificationSignal::query()->create([
                    'tenant_id' => $tenant->id,
                    'product_id' => $item->id,
                    'source' => 'deterministic',
                    'signal_key' => $signal['key'],
                    'value' => $signal['value'],
                    'confidence' => $signal['confidence'],
                    'evidence' => $signal['evidence'],
                ]);
                $createdSignals++;
            }

            foreach ($recommendations as $recommendation) {
                $duplicate = CatalogueRecommendation::query()
                    ->where('tenant_id', $tenant->id)
                    ->where('product_id', $item->id)
                    ->where('type', $recommendation['type'])
                    ->where('status', 'pending')
                    ->exists();
                if ($duplicate) {
                    continue;
                }

                CatalogueRecommendation::query()->create([
                    'tenant_id' => $tenant->id,
                    'product_id' => $item->id,
                    'type' => $recommendation['type'],
                    'status' => 'pending',
                    'risk_level' => $recommendation['risk_level'],
                    'title' => $recommendation['title'],
                    'explanation' => $recommendation['explanation'],
                    'proposed_changes' => $recommendation['proposed_changes'],
                    'evidence' => $recommendation['evidence'],
                    'source' => 'deterministic',
                    'requested_by' => $actorId,
                ]);
                $createdRecommendations++;
            }
        }

        return [
            'products_analyzed' => $products->count(),
            'signals_created' => $createdSignals,
            'recommendations_created' => $createdRecommendations,
        ];
    }

    /**
     * @return array{0: array<int, array<string, mixed>>, 1: array<int, array<string, mixed>>}
     */
    private function analyzeProduct(Tenant $tenant, Product $product): array
    {
        $signals = [];
        $recommendations = [];
        $name = mb_strtolower(trim($product->name));
        $brand = mb_strtolower(trim((string) $product->brand));
        $category = mb_strtolower(trim((string) $product->category?->name));

        $trackingClass = match (true) {
            str_contains($name, 'battery') || str_contains($name, 'phone') || str_contains($name, 'serial') => 'serial-candidate',
            str_contains($name, 'medicine') || str_contains($name, 'milk') || str_contains($name, 'food') || str_contains($name, 'drug') => 'expiry-candidate',
            default => 'quantity',
        };
        $signals[] = [
            'key' => 'tracking_mode',
            'value' => $trackingClass,
            'confidence' => $trackingClass === 'quantity' ? 0.6000 : 0.8200,
            'evidence' => [
                'product_name' => $product->name,
                'method' => 'deterministic_keyword_heuristic',
            ],
        ];

        if ($trackingClass !== 'quantity' && $product->tracking_mode === 'quantity') {
            $recommendations[] = [
                'type' => 'tracking_mode',
                'risk_level' => 'medium',
                'title' => "Review tracking mode for {$product->name}",
                'explanation' => "The product name indicates {$trackingClass}, but the catalogue currently uses {$product->tracking_mode}.",
                'proposed_changes' => [
                    'tracking_mode' => $trackingClass === 'serial-candidate' ? 'serial' : 'expiry',
                ],
                'evidence' => [
                    'product_name' => $product->name,
                    'detected_class' => $trackingClass,
                    'current_tracking_mode' => $product->tracking_mode,
                ],
            ];
        }

        if ($category === '' && $brand !== '') {
            $signals[] = [
                'key' => 'category',
                'value' => 'missing',
                'confidence' => 0.9000,
                'evidence' => ['brand' => $product->brand, 'method' => 'required_field_check'],
            ];
            $recommendations[] = [
                'type' => 'category_assignment',
                'risk_level' => 'low',
                'title' => "Assign a category to {$product->name}",
                'explanation' => 'The product has a brand but no catalogue category.',
                'proposed_changes' => ['category_id' => null],
                'evidence' => ['brand' => $product->brand, 'category_present' => false],
            ];
        }

        $missingBarcode = $product->variants->every(
            fn ($variant): bool => $variant->barcodes->isEmpty(),
        );
        if ($missingBarcode) {
            $signals[] = [
                'key' => 'barcode',
                'value' => 'missing',
                'confidence' => 1.0000,
                'evidence' => ['variant_count' => $product->variants->count(), 'method' => 'barcode_coverage_check'],
            ];
            $recommendations[] = [
                'type' => 'barcode_assignment',
                'risk_level' => 'low',
                'title' => "Add a barcode to {$product->name}",
                'explanation' => 'No barcode is attached to any active catalogue variant.',
                'proposed_changes' => ['barcode' => null],
                'evidence' => ['barcode_count' => 0],
            ];
        }

        $packagingCount = $product->variants->filter(
            fn ($variant): bool => $variant->packaging_unit_id !== null,
        )->count();
        if ($packagingCount > 0) {
            $signals[] = [
                'key' => 'packaging',
                'value' => 'declared',
                'confidence' => 1.0000,
                'evidence' => ['packaging_variant_count' => $packagingCount, 'method' => 'unit_coverage_check'],
            ];
        }

        return [$signals, $recommendations];
    }

    public function approve(Tenant $tenant, CatalogueRecommendation $recommendation, int $reviewerId, ?string $reason): CatalogueRecommendation
    {
        $this->assertTenantAndPending($tenant, $recommendation);
        if ($recommendation->requested_by === $reviewerId) {
            throw ValidationException::withMessages([
                'recommendation' => ['The recommendation requester cannot approve their own recommendation.'],
            ]);
        }

        return DB::transaction(function () use ($recommendation, $reviewerId, $reason): CatalogueRecommendation {
            $product = $recommendation->product()->lockForUpdate()->firstOrFail();

            if ($recommendation->type === 'tracking_mode') {
                $trackingMode = $recommendation->proposed_changes['tracking_mode'] ?? null;
                if (in_array($trackingMode, ['quantity', 'batch', 'serial', 'expiry', 'combination', 'service'], true)) {
                    $product->update(['tracking_mode' => $trackingMode]);
                }
            }

            $recommendation->update([
                'status' => 'approved',
                'reviewed_by' => $reviewerId,
                'reviewed_at' => now(),
                'decision_reason' => $reason,
            ]);

            return $recommendation->refresh();
        });
    }

    public function reject(Tenant $tenant, CatalogueRecommendation $recommendation, int $reviewerId, string $reason): CatalogueRecommendation
    {
        $this->assertTenantAndPending($tenant, $recommendation);
        $recommendation->update([
            'status' => 'rejected',
            'reviewed_by' => $reviewerId,
            'reviewed_at' => now(),
            'decision_reason' => $reason,
        ]);

        return $recommendation->refresh();
    }

    private function assertTenantAndPending(Tenant $tenant, CatalogueRecommendation $recommendation): void
    {
        if ($recommendation->tenant_id !== $tenant->id) {
            throw ValidationException::withMessages([
                'recommendation' => ['The recommendation does not belong to this tenant.'],
            ]);
        }
        if ($recommendation->status !== 'pending') {
            throw ValidationException::withMessages([
                'recommendation' => ['Only pending recommendations can be reviewed.'],
            ]);
        }
    }
}
