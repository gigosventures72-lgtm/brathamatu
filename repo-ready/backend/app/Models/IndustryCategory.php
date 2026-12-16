<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class IndustryCategory extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'suggested_capabilities' => 'array',
            'required_onboarding_questions' => 'array',
            'configuration_pack_refs' => 'array',
            'suggested_catalogue_attributes' => 'array',
        ];
    }

    public function taxonomyVersion(): BelongsTo
    {
        return $this->belongsTo(IndustryTaxonomyVersion::class, 'industry_taxonomy_version_id');
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    public function children(): HasMany
    {
        return $this->hasMany(self::class, 'parent_id');
    }

    public function tenantActivities(): HasMany
    {
        return $this->hasMany(TenantActivity::class);
    }
}
