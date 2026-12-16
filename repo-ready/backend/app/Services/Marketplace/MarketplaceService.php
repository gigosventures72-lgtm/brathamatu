<?php

namespace App\Services\Marketplace;

use App\Models\Deliverer;
use App\Models\DeliveryZone;
use App\Models\MarketplaceListing;
use App\Models\MarketplaceOrder;
use App\Models\MarketplaceSellerEnrollment;
use App\Models\ProductVariant;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Notifications\NotificationService;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class MarketplaceService
{
    public function __construct(private readonly NotificationService $notifications) {}

    // ------------------------------------------------------------------
    // Seller enrolment (tenant activation, approved by the platform admin)
    // ------------------------------------------------------------------

    /**
     * @return array<string, mixed>
     */
    public function sellerStatus(Tenant $tenant): array
    {
        $enrollment = $this->enrollmentFor($tenant);

        return [
            'enrollment' => $enrollment === null ? null : $this->enrollmentPayload($enrollment),
            'active' => $enrollment?->isActive() ?? false,
            'zones_count' => DeliveryZone::where('tenant_id', $tenant->id)->where('active', true)->count(),
            'deliverers_count' => Deliverer::where('tenant_id', $tenant->id)->where('active', true)->count(),
            'listings_count' => MarketplaceListing::where('tenant_id', $tenant->id)->count(),
            'open_orders_count' => MarketplaceOrder::where('tenant_id', $tenant->id)
                ->whereIn('status', ['placed', 'confirmed'])->count(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function requestActivation(Tenant $tenant, User $user, ?string $message): array
    {
        $enrollment = $this->enrollmentFor($tenant);

        if ($enrollment?->isActive()) {
            throw ValidationException::withMessages(['marketplace' => ['Marketplace selling is already active for this business.']]);
        }
        if ($enrollment?->status === 'pending') {
            return $this->enrollmentPayload($enrollment->fresh());
        }

        if ($enrollment === null) {
            $enrollment = MarketplaceSellerEnrollment::create([
                'tenant_id' => $tenant->id,
                'status' => 'pending',
                'message' => $message,
            ]);
        } else {
            $enrollment->update([
                'status' => 'pending',
                'message' => $message,
                'decision_reason' => null,
                'reviewed_by' => null,
                'reviewed_at' => null,
            ]);
        }

        $this->notifyPlatformAdmins(
            'marketplace_activation_request',
            "Marketplace activation request — {$tenant->name}",
            $message,
            ['tenant_id' => $tenant->uuid, 'enrollment_id' => $enrollment->uuid],
        );

        return $this->enrollmentPayload($enrollment->fresh());
    }

    // ------------------------------------------------------------------
    // Seller listings
    // ------------------------------------------------------------------

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function createListing(Tenant $tenant, User $user, array $data): array
    {
        $this->assertSellerActive($tenant);

        $variant = null;
        if (! empty($data['variant_id'])) {
            $variant = ProductVariant::where('tenant_id', $tenant->id)
                ->where('uuid', (string) $data['variant_id'])
                ->where('status', 'active')
                ->with('product:id,name')
                ->first();
            if ($variant === null) {
                throw ValidationException::withMessages(['variant_id' => ['The selected catalogue product is not available.']]);
            }
        }

        $listing = MarketplaceListing::create([
            'tenant_id' => $tenant->id,
            'variant_id' => $variant?->id,
            'title' => $data['title'],
            'description' => $data['description'] ?? null,
            'image_url' => $data['image_url'] ?? null,
            'price' => $data['price'],
            'currency' => strtoupper((string) ($data['currency'] ?? 'KES')),
            'stock_quantity' => $data['stock_quantity'] ?? null,
            'advertisement_fee' => $data['advertisement_fee'] ?? 0,
            'fee_currency' => strtoupper((string) ($data['fee_currency'] ?? 'KES')),
            'payment_status' => 'unpaid',
            'status' => 'pending_payment',
        ]);

        return $this->listingPayload($listing->fresh(['tenant', 'variant.product']));
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function updateListing(Tenant $tenant, MarketplaceListing $listing, array $data): array
    {
        abort_unless($listing->tenant_id === $tenant->id, 404);
        $this->assertSellerActive($tenant);
        abort_if(in_array($listing->status, ['active', 'suspended']), 422, 'This listing has already been reviewed and can no longer be edited. Withdraw it and create a new one instead.');

        $fillable = ['title', 'description', 'image_url', 'price', 'currency', 'stock_quantity', 'advertisement_fee', 'fee_currency'];
        $listing->update(collect($data)->only($fillable)->all());

        return $this->listingPayload($listing->fresh(['tenant', 'variant.product']));
    }

    public function withdrawListing(Tenant $tenant, MarketplaceListing $listing): void
    {
        abort_unless($listing->tenant_id === $tenant->id, 404);
        abort_unless(in_array($listing->status, ['pending_payment', 'pending_review', 'rejected']), 422, 'Only unpaid or rejected listings can be withdrawn.');
        $listing->update(['status' => 'withdrawn']);
    }

    /**
     * Tenant claims they have paid the super admin for the advertisement.
     *
     * @return array<string, mixed>
     */
    public function claimListingPayment(Tenant $tenant, MarketplaceListing $listing, string $reference): array
    {
        abort_unless($listing->tenant_id === $tenant->id, 404);
        abort_unless($listing->status === 'pending_payment', 422, 'This listing is not awaiting payment.');
        abort_if($listing->advertisement_fee <= 0, 422, 'No advertisement fee is set for this listing.');

        $listing->update([
            'payment_status' => 'claimed',
            'payment_reference' => $reference,
            'payment_claimed_at' => now(),
            'status' => 'pending_review',
        ]);

        return $this->listingPayload($listing->fresh(['tenant', 'variant.product']));
    }

    /**
     * @return array{listings: array<int, array<string, mixed>>, counts: array<string, int>}
     */
    public function sellerListings(Tenant $tenant, array $filters = []): array
    {
        $query = MarketplaceListing::where('tenant_id', $tenant->id)
            ->with(['tenant:id,name,slug', 'variant.product:id,name'])->withCount('orders');

        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        $paginator = $query->orderByDesc('created_at')->paginate(min((int) ($filters['per_page'] ?? 50), 100));

        return [
            'listings' => collect($paginator->items())->map(fn (MarketplaceListing $l) => $this->listingPayload($l))->all(),
            'counts' => [
                'total' => MarketplaceListing::where('tenant_id', $tenant->id)->count(),
                'active' => MarketplaceListing::where('tenant_id', $tenant->id)->where('status', 'active')->count(),
                'pending_payment' => MarketplaceListing::where('tenant_id', $tenant->id)->where('status', 'pending_payment')->count(),
                'pending_review' => MarketplaceListing::where('tenant_id', $tenant->id)->where('status', 'pending_review')->count(),
            ],
            'pagination' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ];
    }

    // ------------------------------------------------------------------
    // Seller orders, delivery zones & deliverers
    // ------------------------------------------------------------------

    /**
     * @return array{orders: array<int, array<string, mixed>>, counts: array<string, int>}
     */
    public function sellerOrders(Tenant $tenant, array $filters = []): array
    {
        $query = MarketplaceOrder::where('tenant_id', $tenant->id)
            ->with(['listing', 'buyer:id,name', 'buyerTenant:id,name', 'deliveryZone', 'deliverer']);

        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        $paginator = $query->orderByDesc('created_at')->paginate(min((int) ($filters['per_page'] ?? 50), 100));

        return [
            'orders' => collect($paginator->items())->map(fn (MarketplaceOrder $o) => $this->orderPayload($o))->all(),
            'counts' => [
                'total' => MarketplaceOrder::where('tenant_id', $tenant->id)->count(),
                'open' => MarketplaceOrder::where('tenant_id', $tenant->id)->whereIn('status', ['placed', 'confirmed'])->count(),
            ],
            'pagination' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function updateOrder(Tenant $tenant, MarketplaceOrder $order, array $data): array
    {
        abort_unless($order->tenant_id === $tenant->id, 404);

        if (isset($data['status'])) {
            abort_unless(in_array($data['status'], ['placed', 'confirmed', 'fulfilled', 'cancelled'], true), 422, 'Invalid order status.');
            abort_if($order->status === 'fulfilled' || $order->status === 'cancelled', 422, 'This order is already closed.');
        }

        $updates = [];
        foreach (['status', 'seller_note'] as $key) {
            if (array_key_exists($key, $data)) {
                $updates[$key] = $data[$key];
            }
        }
        if (array_key_exists('deliverer_id', $data) && $data['deliverer_id'] !== null) {
            $deliverer = Deliverer::where('tenant_id', $tenant->id)->where('uuid', (string) $data['deliverer_id'])->first();
            abort_if($deliverer === null, 422, 'The selected deliverer does not exist.');
            $updates['deliverer_id'] = $deliverer->id;
        } elseif (array_key_exists('deliverer_id', $data)) {
            $updates['deliverer_id'] = null;
        }

        $order->update($updates);
        $order->refresh()->load(['listing', 'buyer:id,name', 'buyerTenant:id,name', 'deliveryZone', 'deliverer']);

        $this->notifications->notify(
            $order->buyer,
            'marketplace_order_update',
            "Marketplace order {$order->reference} — {$order->status}",
            $order->listing?->title,
            ['order_id' => $order->uuid, 'status' => $order->status],
            $order->buyer_tenant_id,
        );

        return $this->orderPayload($order);
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function createZone(Tenant $tenant, array $data): array
    {
        $zone = DeliveryZone::create([
            'tenant_id' => $tenant->id,
            'name' => $data['name'],
            'coverage' => $data['coverage'] ?? null,
            'fee' => $data['fee'] ?? 0,
            'currency' => strtoupper((string) ($data['currency'] ?? 'KES')),
            'active' => $data['active'] ?? true,
        ]);

        return $this->zonePayload($zone);
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function updateZone(Tenant $tenant, DeliveryZone $zone, array $data): array
    {
        abort_unless($zone->tenant_id === $tenant->id, 404);
        $zone->update(collect($data)->only(['name', 'coverage', 'fee', 'currency', 'active'])->all());

        return $this->zonePayload($zone->fresh());
    }

    public function deleteZone(Tenant $tenant, DeliveryZone $zone): void
    {
        abort_unless($zone->tenant_id === $tenant->id, 404);
        abort_if($zone->orders()->exists(), 422, 'This delivery zone is used by marketplace orders and cannot be deleted. Deactivate it instead.');
        $zone->delete();
    }

    /**
     * @return array{zones: array<int, array<string, mixed>>, deliverers: array<int, array<string, mixed>>}
     */
    public function deliverySetup(Tenant $tenant): array
    {
        return [
            'zones' => DeliveryZone::where('tenant_id', $tenant->id)->orderBy('name')->get()
                ->map(fn (DeliveryZone $z) => $this->zonePayload($z))->all(),
            'deliverers' => Deliverer::where('tenant_id', $tenant->id)->orderBy('name')->get()
                ->map(fn (Deliverer $d) => $this->delivererPayload($d))->all(),
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function createDeliverer(Tenant $tenant, array $data): array
    {
        $deliverer = Deliverer::create([
            'tenant_id' => $tenant->id,
            'name' => $data['name'],
            'phone' => $data['phone'] ?? null,
            'email' => $data['email'] ?? null,
            'notes' => $data['notes'] ?? null,
            'active' => $data['active'] ?? true,
        ]);

        return $this->delivererPayload($deliverer);
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function updateDeliverer(Tenant $tenant, Deliverer $deliverer, array $data): array
    {
        abort_unless($deliverer->tenant_id === $tenant->id, 404);
        $deliverer->update(collect($data)->only(['name', 'phone', 'email', 'notes', 'active'])->all());

        return $this->delivererPayload($deliverer->fresh());
    }

    public function deleteDeliverer(Tenant $tenant, Deliverer $deliverer): void
    {
        abort_unless($deliverer->tenant_id === $tenant->id, 404);
        abort_if($deliverer->orders()->exists(), 422, 'This deliverer is assigned to marketplace orders and cannot be deleted. Deactivate them instead.');
        $deliverer->delete();
    }

    // ------------------------------------------------------------------
    // Buyer side — browse & purchase (any authenticated user)
    // ------------------------------------------------------------------

    /**
     * @param  array<string, mixed>  $filters
     * @return array{listings: array<int, array<string, mixed>>, pagination: array<string, int>}
     */
    public function browse(array $filters = []): array
    {
        $query = MarketplaceListing::query()
            ->where('status', 'active')
            ->whereHas('tenant', fn ($q) => $q->where('status', 'active'))
            ->with(['tenant:id,name,slug', 'variant.product:id,name'])->withCount('orders');

        if (! empty($filters['search'])) {
            $term = '%'.trim((string) $filters['search']).'%';
            $query->where(fn ($q) => $q->where('title', 'like', $term)->orWhere('description', 'like', $term));
        }
        if (! empty($filters['tenant_id'])) {
            $tenant = Tenant::where('uuid', (string) $filters['tenant_id'])->first();
            if ($tenant !== null) {
                $query->where('tenant_id', $tenant->id);
            }
        }
        if (! empty($filters['featured'])) {
            $query->where('is_featured', true);
        }

        $paginator = $query
            ->orderByDesc('is_featured')
            ->orderByDesc('created_at')
            ->paginate(min((int) ($filters['per_page'] ?? 24), 48));

        return [
            'listings' => collect($paginator->items())->map(fn (MarketplaceListing $l) => $this->listingPayload($l, public: true))->all(),
            'pagination' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function listingDetail(MarketplaceListing $listing): array
    {
        abort_unless($listing->status === 'active' && $listing->tenant?->status === 'active', 404);
        $listing->load(['tenant:id,name,slug', 'variant.product:id,name']);

        return $this->listingPayload($listing, public: true) + [
            'delivery_zones' => DeliveryZone::where('tenant_id', $listing->tenant_id)->where('active', true)
                ->orderBy('fee')->get()->map(fn (DeliveryZone $z) => $this->zonePayload($z))->all(),
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function placeOrder(User $buyer, Tenant $buyerTenant, MarketplaceListing $listing, array $data): array
    {
        abort_unless($listing->status === 'active', 422, 'This listing is no longer available.');
        abort_unless($listing->tenant?->status === 'active', 422, 'The seller is no longer active on the marketplace.');
        abort_if($listing->tenant_id === $buyerTenant->id, 422, 'You cannot buy your own business\'s listings.');

        $quantity = (float) $data['quantity'];
        abort_if($quantity <= 0, 422, 'Quantity must be greater than zero.');
        if ($listing->stock_quantity !== null) {
            abort_if((float) $listing->stock_quantity < $quantity, 422, 'Not enough stock available for this listing.');
        }

        $zone = null;
        if (! empty($data['delivery_zone_id'])) {
            $zone = DeliveryZone::where('tenant_id', $listing->tenant_id)
                ->where('uuid', (string) $data['delivery_zone_id'])
                ->where('active', true)
                ->first();
            abort_if($zone === null, 422, 'The selected delivery zone is not available.');
        }

        $unitPrice = (float) $listing->price;
        $deliveryFee = $zone !== null ? (float) $zone->fee : 0.0;
        $total = round($unitPrice * $quantity + $deliveryFee, 2);

        $order = DB::transaction(function () use ($buyer, $buyerTenant, $listing, $data, $zone, $quantity, $unitPrice, $deliveryFee, $total): MarketplaceOrder {
            if ($listing->stock_quantity !== null) {
                $affected = MarketplaceListing::where('id', $listing->id)
                    ->where('stock_quantity', '>=', $quantity)
                    ->decrement('stock_quantity', $quantity);
                abort_if($affected === 0, 422, 'Not enough stock available for this listing.');
                $listing->refresh();
            }

            do {
                $reference = 'MKT-'.strtoupper(Str::random(8));
            } while (MarketplaceOrder::where('reference', $reference)->exists());

            return MarketplaceOrder::create([
                'reference' => $reference,
                'listing_id' => $listing->id,
                'tenant_id' => $listing->tenant_id,
                'buyer_user_id' => $buyer->id,
                'buyer_tenant_id' => $buyerTenant->id,
                'delivery_zone_id' => $zone?->id,
                'quantity' => $quantity,
                'unit_price' => $unitPrice,
                'delivery_fee' => $deliveryFee,
                'total_amount' => $total,
                'currency' => $listing->currency,
                'status' => 'placed',
                'buyer_note' => $data['buyer_note'] ?? null,
            ]);
        });

        $order->load(['listing', 'buyer:id,name', 'deliveryZone']);

        $admins = User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $listing->tenant_id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $listing->tenant_id)
                ->whereIn('roles.slug', ['business-owner', 'business-admin', 'pos-manager']))
            ->get();

        $this->notifications->notify(
            $admins,
            'marketplace_order_placed',
            "New marketplace order {$order->reference}",
            "{$buyer->name} ordered {$quantity} × {$listing->title} for ".number_format($total, 2).' '.$order->currency,
            ['order_id' => $order->uuid, 'listing_id' => $listing->uuid],
            $listing->tenant_id,
        );

        return $this->orderPayload($order);
    }

    /**
     * @return array{orders: array<int, array<string, mixed>>, pagination: array<string, int>}
     */
    public function buyerOrders(User $buyer): array
    {
        $paginator = MarketplaceOrder::where('buyer_user_id', $buyer->id)
            ->with(['listing.tenant:id,name,slug', 'listing:id,title', 'deliveryZone', 'deliverer:id,name,phone'])
            ->orderByDesc('created_at')
            ->paginate(50);

        return [
            'orders' => collect($paginator->items())->map(fn (MarketplaceOrder $o) => $this->orderPayload($o))->all(),
            'pagination' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ];
    }

    // ------------------------------------------------------------------
    // Platform admin
    // ------------------------------------------------------------------

    /**
     * @return array{enrollments: array<int, array<string, mixed>>, counts: array<string, int>}
     */
    public function platformEnrollments(array $filters = []): array
    {
        $query = MarketplaceSellerEnrollment::with(['tenant:id,name,slug', 'reviewer:id,name']);
        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        $paginator = $query->orderByRaw("CASE WHEN status = 'pending' THEN 0 ELSE 1 END")->orderByDesc('created_at')->paginate(50);

        return [
            'enrollments' => collect($paginator->items())->map(fn (MarketplaceSellerEnrollment $e) => $this->enrollmentPayload($e))->all(),
            'counts' => [
                'pending' => MarketplaceSellerEnrollment::where('status', 'pending')->count(),
                'active' => MarketplaceSellerEnrollment::where('status', 'active')->count(),
            ],
            'pagination' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function reviewEnrollment(MarketplaceSellerEnrollment $enrollment, User $admin, string $decision, ?string $reason): array
    {
        abort_unless(in_array($decision, ['approve', 'reject'], true), 422, 'Decision must be approve or reject.');
        abort_if($enrollment->status !== 'pending', 422, 'This request has already been reviewed.');

        $enrollment->update([
            'status' => $decision === 'approve' ? 'active' : 'rejected',
            'decision_reason' => $reason,
            'reviewed_by' => $admin->id,
            'reviewed_at' => now(),
        ]);

        $this->notifications->notify(
            $this->tenantAdmins($enrollment->tenant_id),
            'marketplace_activation_'.$decision,
            'Marketplace selling '.($decision === 'approve' ? 'activated' : 'request declined').' — '.$enrollment->tenant?->name,
            $reason,
            ['enrollment_id' => $enrollment->uuid],
            $enrollment->tenant_id,
        );

        return $this->enrollmentPayload($enrollment->fresh(['tenant:id,name,slug', 'reviewer:id,name']));
    }

    /**
     * @return array{listings: array<int, array<string, mixed>>, counts: array<string, int>}
     */
    public function platformListings(array $filters = []): array
    {
        $query = MarketplaceListing::with(['tenant:id,name,slug', 'variant.product:id,name', 'reviewer:id,name'])->withCount('orders');
        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        $paginator = $query->orderByRaw("CASE WHEN status = 'pending_review' THEN 0 WHEN status = 'pending_payment' THEN 1 ELSE 2 END")
            ->orderByDesc('created_at')->paginate(50);

        return [
            'listings' => collect($paginator->items())->map(fn (MarketplaceListing $l) => $this->listingPayload($l))->all(),
            'counts' => [
                'pending_review' => MarketplaceListing::where('status', 'pending_review')->count(),
                'pending_payment' => MarketplaceListing::where('status', 'pending_payment')->count(),
                'active' => MarketplaceListing::where('status', 'active')->count(),
            ],
            'pagination' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function reviewListing(MarketplaceListing $listing, User $admin, string $decision, ?string $reason, bool $featured = false): array
    {
        abort_unless(in_array($decision, ['approve', 'reject'], true), 422, 'Decision must be approve or reject.');
        abort_if(! in_array($listing->status, ['pending_review', 'pending_payment'], true), 422, 'This listing has already been reviewed.');
        abort_if($decision === 'approve' && $listing->advertisement_fee > 0 && $listing->payment_status !== 'claimed', 422, 'The tenant has not submitted a payment reference for this listing.');

        $listing->update([
            'status' => $decision === 'approve' ? 'active' : 'rejected',
            'payment_status' => $decision === 'approve' ? 'verified' : $listing->payment_status,
            'is_featured' => $decision === 'approve' ? $featured : false,
            'decision_reason' => $reason,
            'reviewed_by' => $admin->id,
            'reviewed_at' => now(),
        ]);

        $this->notifications->notify(
            $this->tenantAdmins($listing->tenant_id),
            'marketplace_listing_'.$decision,
            'Marketplace listing '.($decision === 'approve' ? 'approved' : 'declined').' — '.$listing->title,
            $reason,
            ['listing_id' => $listing->uuid],
            $listing->tenant_id,
        );

        return $this->listingPayload($listing->fresh(['tenant:id,name,slug', 'variant.product:id,name', 'reviewer:id,name']));
    }

    /**
     * @return array<string, mixed>
     */
    public function setListingFeatured(MarketplaceListing $listing, User $admin, bool $featured): array
    {
        abort_unless($listing->status === 'active', 422, 'Only active listings can be featured.');
        $listing->update(['is_featured' => $featured]);

        return $this->listingPayload($listing->fresh(['tenant:id,name,slug', 'variant.product:id,name', 'reviewer:id,name']));
    }

    /**
     * @return array<string, mixed>
     */
    public function suspendListing(MarketplaceListing $listing, User $admin, bool $suspend, ?string $reason = null): array
    {
        abort_if($listing->status !== 'active' && ! ($suspend && $listing->status === 'suspended'), 422, 'Only active listings can be suspended.');
        $listing->update([
            'status' => $suspend ? 'suspended' : 'active',
            'decision_reason' => $reason ?? $listing->decision_reason,
        ]);

        return $this->listingPayload($listing->fresh(['tenant:id,name,slug', 'variant.product:id,name', 'reviewer:id,name']));
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    private function enrollmentFor(Tenant $tenant): ?MarketplaceSellerEnrollment
    {
        return MarketplaceSellerEnrollment::where('tenant_id', $tenant->id)->first();
    }

    private function assertSellerActive(Tenant $tenant): void
    {
        $enrollment = $this->enrollmentFor($tenant);
        abort_unless($enrollment?->isActive(), 403, 'Marketplace selling is not activated for this business yet. Request activation from the Marketplace page.');
    }

    /**
     * @return Collection<int, User>
     */
    private function tenantAdmins(int $tenantId)
    {
        return User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $tenantId)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $tenantId)
                ->whereIn('roles.slug', ['business-owner', 'business-admin']))
            ->get();
    }

    private function notifyPlatformAdmins(string $type, string $title, ?string $body, array $data): void
    {
        $admins = User::query()
            ->whereHas('roles', fn ($query) => $query->whereIn('roles.slug', ['platform-admin', 'platform-owner', 'super-admin']))
            ->get();

        $this->notifications->notify($admins, $type, $title, $body, $data, null);
    }

    /**
     * @return array<string, mixed>
     */
    private function enrollmentPayload(MarketplaceSellerEnrollment $enrollment): array
    {
        return [
            'id' => $enrollment->uuid,
            'tenant_id' => $enrollment->tenant?->uuid,
            'tenant_name' => $enrollment->tenant?->name,
            'status' => $enrollment->status,
            'message' => $enrollment->message,
            'decision_reason' => $enrollment->decision_reason,
            'reviewed_by' => $enrollment->reviewer?->name,
            'reviewed_at' => $enrollment->reviewed_at?->toIso8601String(),
            'created_at' => $enrollment->created_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function listingPayload(MarketplaceListing $listing, bool $public = false): array
    {
        $payload = [
            'id' => $listing->uuid,
            'title' => $listing->title,
            'description' => $listing->description,
            'image_url' => $listing->image_url,
            'price' => (float) $listing->price,
            'currency' => $listing->currency,
            'stock_quantity' => $listing->stock_quantity === null ? null : (float) $listing->stock_quantity,
            'status' => $listing->status,
            'is_featured' => (bool) $listing->is_featured,
            'purchasable' => $listing->isPurchasable(),
            'tenant' => $listing->tenant ? [
                'id' => $listing->tenant->uuid,
                'name' => $listing->tenant->name,
                'slug' => $listing->tenant->slug ?? null,
            ] : null,
            'product' => $listing->variant?->product ? ['id' => $listing->variant->product->uuid ?? null, 'name' => $listing->variant->product->name] : null,
            'variant' => $listing->variant ? ['id' => $listing->variant->uuid, 'name' => $listing->variant->name ?? null, 'sku' => $listing->variant->sku ?? null] : null,
            'created_at' => $listing->created_at?->toIso8601String(),
        ];

        if (! $public) {
            $payload += [
                'advertisement_fee' => (float) $listing->advertisement_fee,
                'fee_currency' => $listing->fee_currency,
                'payment_status' => $listing->payment_status,
                'payment_reference' => $listing->payment_reference,
                'payment_claimed_at' => $listing->payment_claimed_at?->toIso8601String(),
                'decision_reason' => $listing->decision_reason,
                'reviewed_by' => $listing->reviewer?->name,
                'reviewed_at' => $listing->reviewed_at?->toIso8601String(),
                'orders_count' => $listing->orders_count ?? $listing->orders()->count(),
            ];
        }

        return $payload;
    }

    /**
     * @return array<string, mixed>
     */
    private function orderPayload(MarketplaceOrder $order): array
    {
        return [
            'id' => $order->uuid,
            'reference' => $order->reference,
            'status' => $order->status,
            'quantity' => (float) $order->quantity,
            'unit_price' => (float) $order->unit_price,
            'delivery_fee' => (float) $order->delivery_fee,
            'total_amount' => (float) $order->total_amount,
            'currency' => $order->currency,
            'buyer_note' => $order->buyer_note,
            'seller_note' => $order->seller_note,
            'created_at' => $order->created_at?->toIso8601String(),
            'listing' => $order->listing ? [
                'id' => $order->listing->uuid,
                'title' => $order->listing->title,
                'price' => (float) $order->listing->price,
                'currency' => $order->listing->currency,
                'tenant' => $order->listing->tenant ? ['id' => $order->listing->tenant->uuid, 'name' => $order->listing->tenant->name] : null,
            ] : null,
            'tenant' => $order->tenant ? ['id' => $order->tenant->uuid, 'name' => $order->tenant->name] : null,
            'buyer' => $order->buyer ? ['id' => $order->buyer->uuid ?? null, 'name' => $order->buyer->name] : null,
            'buyer_tenant' => $order->buyerTenant ? ['id' => $order->buyerTenant->uuid, 'name' => $order->buyerTenant->name] : null,
            'delivery_zone' => $order->deliveryZone ? $this->zonePayload($order->deliveryZone) : null,
            'deliverer' => $order->deliverer ? $this->delivererPayload($order->deliverer) : null,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function zonePayload(DeliveryZone $zone): array
    {
        return [
            'id' => $zone->uuid,
            'name' => $zone->name,
            'coverage' => $zone->coverage,
            'fee' => (float) $zone->fee,
            'currency' => $zone->currency,
            'active' => (bool) $zone->active,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function delivererPayload(Deliverer $deliverer): array
    {
        return [
            'id' => $deliverer->uuid,
            'name' => $deliverer->name,
            'phone' => $deliverer->phone,
            'email' => $deliverer->email,
            'notes' => $deliverer->notes,
            'active' => (bool) $deliverer->active,
        ];
    }
}
