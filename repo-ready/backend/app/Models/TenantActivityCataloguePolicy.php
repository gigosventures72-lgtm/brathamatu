<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;

class TenantActivityCataloguePolicy extends Model
{
    use HasPublicId;

    protected $fillable = [
        'tenant_id',
        'tenant_activity_id',
        'catalogue_scope',
        'configuration',
        'updated_by',
    ];

    protected function casts(): array
    {
        return ['configuration' => 'array'];
    }
}
