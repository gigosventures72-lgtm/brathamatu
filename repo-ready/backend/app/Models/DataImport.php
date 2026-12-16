<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class DataImport extends Model
{
    use BelongsToTenant, HasPublicId;

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'headers' => 'array',
            'mapping' => 'array',
            'size' => 'integer',
        ];
    }

    public function rows(): HasMany
    {
        return $this->hasMany(DataImportRow::class, 'import_id')->orderBy('row_number');
    }
}
