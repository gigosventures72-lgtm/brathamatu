<?php

namespace App\Http\Resources;

use App\Models\Tenant;
use App\Support\TenantUrl;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin Tenant
 */
final class TenantResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->uuid,
            'slug' => $this->slug,
            'url' => TenantUrl::forTenant($this),
            'name' => $this->name,
            'legal_name' => $this->legal_name,
            'business_type' => $this->business_type,
            'registration_number' => $this->registration_number,
            'tax_pin' => $this->tax_pin,
            'industry' => $this->industry,
            'email' => $this->email,
            'phone' => $this->phone,
            'address' => $this->address,
            'timezone' => $this->timezone,
            'status' => $this->status,
            'operating_mode' => $this->operating_mode,
            'requested_modules' => $this->requested_modules ?: ['stocktaking'],
            'activities' => $this->whenLoaded('activities', fn () => $this->activities->map(fn ($activity): array => [
                'id' => $activity->uuid,
                'name' => $activity->name,
                'status' => $activity->status,
                'is_primary' => (bool) $activity->is_primary,
                'category' => $activity->category ? [
                    'slug' => $activity->category->slug,
                    'name' => $activity->category->name,
                ] : null,
            ])->values()),
            'members_count' => $this->whenCounted('members'),
            'branches_count' => $this->whenCounted('branches'),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
