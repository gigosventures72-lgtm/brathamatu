<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\CatalogueAttributeDefinition;
use App\Models\CatalogueAttributeValue;
use App\Models\CatalogueClassificationSignal;
use App\Models\CatalogueRecommendation;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Tenant;
use App\Services\Audit\AuditLogger;
use App\Services\Catalogue\CatalogueIntelligenceService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class CatalogueIntelligenceController extends Controller
{
    use ChecksTenantAccess;

    public function attributes(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        $definitions = CatalogueAttributeDefinition::query()
            ->where('tenant_id', $tenant->id)
            ->orderBy('label')
            ->get();

        return ApiResponse::success($definitions->map(fn (CatalogueAttributeDefinition $definition): array => [
            'id' => $definition->uuid,
            'key' => $definition->key,
            'label' => $definition->label,
            'value_type' => $definition->value_type,
            'allowed_values' => $definition->allowed_values,
            'required' => $definition->required,
            'status' => $definition->status,
        ]));
    }

    public function storeAttribute(
        Request $request,
        Tenant $tenant,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.update');
        $data = $request->validate([
            'key' => [
                'required',
                'string',
                'max:100',
                'regex:/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/',
                Rule::unique('catalogue_attribute_definitions', 'key')->where('tenant_id', $tenant->id),
            ],
            'label' => ['required', 'string', 'max:160'],
            'value_type' => ['required', Rule::in(['string', 'number', 'boolean', 'integer', 'array'])],
            'allowed_values' => ['sometimes', 'nullable', 'array'],
            'required' => ['sometimes', 'boolean'],
        ]);
        $definition = CatalogueAttributeDefinition::query()->create([
            'tenant_id' => $tenant->id,
            ...$data,
            'status' => 'active',
        ]);
        $audit->log(
            'catalogue.attribute.definition.created',
            $definition,
            null,
            null,
            $definition->only(['key', 'label', 'value_type', 'allowed_values', 'required']),
            $tenant->id,
        );

        return ApiResponse::success($this->attributePayload($definition), 201);
    }

    public function setAttributeValue(
        Request $request,
        Tenant $tenant,
        string $definition,
        string $product,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.update');
        $productModel = Product::query()->where('tenant_id', $tenant->id)->where('uuid', $product)->first();
        $definitionModel = CatalogueAttributeDefinition::query()->where('tenant_id', $tenant->id)->where('uuid', $definition)->first();
        abort_if($productModel === null || $definitionModel === null, 404);
        $product = $productModel;
        $definition = $definitionModel;
        abort_unless($product->tenant_id === $tenant->id && $definition->tenant_id === $tenant->id, 404);
        $data = $request->validate([
            'variant_id' => ['sometimes', 'nullable', 'string'],
            'value' => ['required'],
        ]);

        $variantId = null;
        if (array_key_exists('variant_id', $data) && $data['variant_id'] !== null) {
            $variant = ProductVariant::query()
                ->where('tenant_id', $tenant->id)
                ->where('uuid', $data['variant_id'])
                ->where('product_id', $product->id)
                ->first();
            abort_if($variant === null, 404);
            $variantId = $variant->id;
        }

        $this->validateTypedValue($definition, $data['value']);
        $value = CatalogueAttributeValue::query()->updateOrCreate(
            [
                'tenant_id' => $tenant->id,
                'product_id' => $product->id,
                'variant_id' => $variantId,
                'attribute_definition_id' => $definition->id,
            ],
            [
                'value' => $data['value'],
                'updated_by' => $request->user()->id,
            ],
        );
        $audit->log(
            'catalogue.attribute.value.updated',
            $value,
            null,
            null,
            [
                'product_id' => $product->uuid,
                'attribute_key' => $definition->key,
                'value' => $data['value'],
            ],
            $tenant->id,
        );

        return ApiResponse::success([
            'id' => $value->id,
            'attribute' => $this->attributePayload($definition),
            'value' => $data['value'],
        ]);
    }

    public function signals(Request $request, Tenant $tenant, Product $product): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        abort_unless($product->tenant_id === $tenant->id, 404);
        $signals = CatalogueClassificationSignal::query()
            ->where('tenant_id', $tenant->id)
            ->where('product_id', $product->id)
            ->latest('id')
            ->limit(100)
            ->get();

        return ApiResponse::success($signals->map(fn (CatalogueClassificationSignal $signal): array => [
            'id' => $signal->uuid,
            'source' => $signal->source,
            'key' => $signal->signal_key,
            'value' => $signal->value,
            'confidence' => (float) $signal->confidence,
            'evidence' => $signal->evidence,
            'created_at' => $signal->created_at?->toIso8601String(),
        ]));
    }

    public function analyze(
        Request $request,
        Tenant $tenant,
        CatalogueIntelligenceService $intelligence,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.update');
        $data = $request->validate([
            'product_id' => ['sometimes', 'nullable', 'string'],
        ]);
        $product = null;
        if (! empty($data['product_id'])) {
            $product = Product::query()
                ->where('tenant_id', $tenant->id)
                ->where('uuid', $data['product_id'])
                ->first();
            abort_if($product === null, 404);
        }
        $result = $intelligence->analyze($tenant, $product, $request->user()->id);
        $audit->log(
            'catalogue.intelligence.analyzed',
            $product,
            null,
            null,
            $result,
            $tenant->id,
        );

        return ApiResponse::success($result);
    }

    public function recommendations(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        $status = $request->validate([
            'status' => ['sometimes', Rule::in(['pending', 'approved', 'rejected'])],
        ])['status'] ?? null;
        $query = CatalogueRecommendation::query()
            ->where('tenant_id', $tenant->id)
            ->with('product')
            ->latest('id');
        if ($status !== null) {
            $query->where('status', $status);
        }

        return ApiResponse::success($query->limit(200)->get()->map(
            fn (CatalogueRecommendation $recommendation): array => $this->recommendationPayload($recommendation),
        ));
    }

    public function approve(
        Request $request,
        Tenant $tenant,
        string $recommendation,
        CatalogueIntelligenceService $intelligence,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.confirm');
        $recommendationModel = CatalogueRecommendation::query()->where('tenant_id', $tenant->id)->where('uuid', $recommendation)->first();
        abort_if($recommendationModel === null, 404);
        $recommendation = $recommendationModel;
        $data = $request->validate([
            'reason' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);
        $approved = $intelligence->approve($tenant, $recommendation, $request->user()->id, $data['reason'] ?? null);
        $audit->log(
            'catalogue.recommendation.approved',
            $approved,
            $approved->decision_reason,
            null,
            $this->recommendationPayload($approved),
            $tenant->id,
        );

        return ApiResponse::success($this->recommendationPayload($approved));
    }

    public function reject(
        Request $request,
        Tenant $tenant,
        string $recommendation,
        CatalogueIntelligenceService $intelligence,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.confirm');
        $recommendationModel = CatalogueRecommendation::query()->where('tenant_id', $tenant->id)->where('uuid', $recommendation)->first();
        abort_if($recommendationModel === null, 404);
        $recommendation = $recommendationModel;
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:2000'],
        ]);
        $rejected = $intelligence->reject($tenant, $recommendation, $request->user()->id, $data['reason']);
        $audit->log(
            'catalogue.recommendation.rejected',
            $rejected,
            $rejected->decision_reason,
            null,
            $this->recommendationPayload($rejected),
            $tenant->id,
        );

        return ApiResponse::success($this->recommendationPayload($rejected));
    }

    private function validateTypedValue(CatalogueAttributeDefinition $definition, mixed $value): void
    {
        $valid = match ($definition->value_type) {
            'string' => is_string($value),
            'number' => is_int($value) || is_float($value),
            'integer' => is_int($value),
            'boolean' => is_bool($value),
            'array' => is_array($value),
            default => false,
        };
        if (! $valid) {
            throw ValidationException::withMessages([
                'value' => ["The value must be of type {$definition->value_type}."],
            ]);
        }
        if ($definition->allowed_values !== null
            && ! in_array($value, $definition->allowed_values, true)) {
            throw ValidationException::withMessages([
                'value' => ['The value is not allowed for this attribute.'],
            ]);
        }
    }

    private function attributePayload(CatalogueAttributeDefinition $definition): array
    {
        return [
            'id' => $definition->uuid,
            'key' => $definition->key,
            'label' => $definition->label,
            'value_type' => $definition->value_type,
            'allowed_values' => $definition->allowed_values,
            'required' => $definition->required,
            'status' => $definition->status,
        ];
    }

    private function recommendationPayload(CatalogueRecommendation $recommendation): array
    {
        return [
            'id' => $recommendation->uuid,
            'product_id' => $recommendation->product?->uuid,
            'product_name' => $recommendation->product?->name,
            'type' => $recommendation->type,
            'status' => $recommendation->status,
            'risk_level' => $recommendation->risk_level,
            'title' => $recommendation->title,
            'explanation' => $recommendation->explanation,
            'proposed_changes' => $recommendation->proposed_changes,
            'evidence' => $recommendation->evidence,
            'source' => $recommendation->source,
            'requested_by' => $recommendation->requested_by,
            'reviewed_by' => $recommendation->reviewed_by,
            'reviewed_at' => $recommendation->reviewed_at?->toIso8601String(),
            'decision_reason' => $recommendation->decision_reason,
            'created_at' => $recommendation->created_at?->toIso8601String(),
        ];
    }
}
