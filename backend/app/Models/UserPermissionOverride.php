<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class UserPermissionOverride extends Model
{
    /**
     * Permissions a tenant administrator may grant to an individual member
     * outside their role bundle.
     *
     * @var array<int, string>
     */
    public const GRANTABLE_PERMISSIONS = ['pos.discount.create'];

    protected $guarded = [];

    /**
     * Replace this member's grant overrides for every grantable permission
     * with the supplied slugs. Non-grantable slugs are ignored.
     *
     * @param  array<int, string>  $permissionSlugs
     */
    public static function syncGrantableOverrides(User $user, Tenant $tenant, array $permissionSlugs): void
    {
        $grantableIds = Permission::whereIn('slug', self::GRANTABLE_PERMISSIONS)->pluck('id');

        self::where('user_id', $user->id)
            ->where('tenant_id', $tenant->id)
            ->whereIn('permission_id', $grantableIds)
            ->delete();

        $grantedIds = Permission::whereIn('slug', array_intersect($permissionSlugs, self::GRANTABLE_PERMISSIONS))
            ->pluck('id');

        foreach ($grantedIds as $permissionId) {
            self::create([
                'user_id' => $user->id,
                'permission_id' => $permissionId,
                'tenant_id' => $tenant->id,
                'effect' => 'grant',
            ]);
        }
    }

    /**
     * Grantable permission slugs currently granted to the user in this tenant.
     *
     * @return array<int, string>
     */
    public static function grantedSlugs(User $user, Tenant $tenant): array
    {
        return self::where('user_id', $user->id)
            ->where('tenant_id', $tenant->id)
            ->where('effect', 'grant')
            ->whereIn('permission_id', Permission::whereIn('slug', self::GRANTABLE_PERMISSIONS)->select('id'))
            ->with('permission')
            ->get()
            ->map(fn (self $override): string => $override->permission->slug)
            ->values()
            ->all();
    }

    public function permission(): BelongsTo
    {
        return $this->belongsTo(Permission::class);
    }
}
