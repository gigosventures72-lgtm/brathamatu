<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;

class PosCustomer extends Model
{
    use BelongsToTenant, HasPublicId;

    protected $guarded = [];

    /**
     * Assign the permanent tracking number once the row id is known. The id
     * is globally unique, so "C-00123" is unique for every customer across
     * all tenants; ids past 99999 just get longer.
     */
    public function assignTrackingNumber(): void
    {
        $this->customer_number = 'C-'.str_pad((string) $this->id, 5, '0', STR_PAD_LEFT);
        $this->save();
    }
}
