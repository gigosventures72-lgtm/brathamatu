<?php

namespace App\Services\Tenancy;

use App\Models\Branch;
use App\Models\Department;
use App\Models\InventoryBalance;
use App\Models\PosShift;
use App\Models\PosTerminal;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\UserDepartmentScope;
use App\Models\Warehouse;
use Illuminate\Validation\ValidationException;

final class TenantStructureDeactivationGuard
{
    public function assertBranchCanDeactivate(Tenant $tenant, Branch $branch): void
    {
        $hasActiveTerminals = PosTerminal::query()
            ->where('tenant_id', $tenant->id)
            ->where('branch_id', $branch->id)
            ->where('status', 'active')
            ->exists();

        if ($hasActiveTerminals) {
            throw ValidationException::withMessages([
                'branch' => ['Deactivate or reassign the active POS terminals in this branch first.'],
            ]);
        }

        $hasOpenShifts = PosShift::query()
            ->where('tenant_id', $tenant->id)
            ->whereNull('closed_at')
            ->whereIn('terminal_id', PosTerminal::query()
                ->where('tenant_id', $tenant->id)
                ->where('branch_id', $branch->id)
                ->select('id'))
            ->exists();

        if ($hasOpenShifts) {
            throw ValidationException::withMessages([
                'branch' => ['Close the open POS shifts in this branch first.'],
            ]);
        }

        if ($this->hasStock($tenant, 'branch_id', $branch->id)) {
            throw ValidationException::withMessages([
                'branch' => ['Move or clear the stock held in this branch before deactivating it.'],
            ]);
        }
    }

    public function assertDepartmentCanDeactivate(Tenant $tenant, Department $department): void
    {
        $hasMembers = UserDepartmentScope::query()
            ->where('tenant_id', $tenant->id)
            ->where('department_id', $department->id)
            ->exists();

        if ($hasMembers) {
            throw ValidationException::withMessages([
                'department' => ['Remove the members assigned to this department before deactivating it.'],
            ]);
        }
    }

    public function assertStockLocationCanDeactivate(Tenant $tenant, StockLocation $location): void
    {
        if ($this->hasStock($tenant, 'stock_location_id', $location->id)) {
            throw ValidationException::withMessages([
                'stock_location' => ['Move or clear the stock held at this location before deactivating it.'],
            ]);
        }
    }

    public function assertWarehouseCanDeactivate(Tenant $tenant, Warehouse $warehouse): void
    {
        $hasActiveLocations = StockLocation::query()
            ->where('tenant_id', $tenant->id)
            ->where('warehouse_id', $warehouse->id)
            ->where('status', 'active')
            ->exists();

        if ($hasActiveLocations) {
            throw ValidationException::withMessages([
                'warehouse' => ['Deactivate the stock locations in this warehouse first.'],
            ]);
        }

        $hasStock = InventoryBalance::query()
            ->where('tenant_id', $tenant->id)
            ->where(function ($query): void {
                $query->where('quantity', '!=', 0)->orWhere('reserved_quantity', '!=', 0);
            })
            ->whereIn('stock_location_id', StockLocation::query()
                ->where('tenant_id', $tenant->id)
                ->where('warehouse_id', $warehouse->id)
                ->select('id'))
            ->exists();

        if ($hasStock) {
            throw ValidationException::withMessages([
                'warehouse' => ['Move or clear the stock held in this warehouse before deactivating it.'],
            ]);
        }
    }

    private function hasStock(Tenant $tenant, string $column, int $id): bool
    {
        return InventoryBalance::query()
            ->where('tenant_id', $tenant->id)
            ->where($column, $id)
            ->where(function ($query): void {
                $query->where('quantity', '!=', 0)->orWhere('reserved_quantity', '!=', 0);
            })
            ->exists();
    }
}
