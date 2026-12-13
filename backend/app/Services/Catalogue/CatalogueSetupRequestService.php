<?php

namespace App\Services\Catalogue;

use App\Models\CatalogueSetupDocument;
use App\Models\CatalogueSetupRequest;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Notifications\NotificationService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class CatalogueSetupRequestService
{
    private const PLATFORM_NOTIFY_ROLES = ['super-admin', 'operations-manager'];

    private const TENANT_ADMIN_ROLES = ['business-owner', 'business-admin'];

    public function __construct(private readonly NotificationService $notifications) {}

    /**
     * @param  array<int, UploadedFile>  $files
     */
    public function submit(Tenant $tenant, User $user, array $data, array $files = []): CatalogueSetupRequest
    {
        $request = CatalogueSetupRequest::create([
            'tenant_id' => $tenant->id,
            'requested_by' => $user->id,
            'status' => 'submitted',
            'estimated_items' => $data['estimated_items'] ?? null,
            'notes' => $data['notes'] ?? null,
        ]);

        foreach ($files as $file) {
            $extension = strtolower($file->getClientOriginalExtension() ?: 'bin');
            $storedName = (string) Str::ulid().'.'.$extension;
            $path = $file->storeAs("catalogue-setup/{$tenant->id}/{$request->id}", $storedName, 'local');

            CatalogueSetupDocument::create([
                'catalogue_setup_request_id' => $request->id,
                'path' => $path,
                'disk' => 'local',
                'original_name' => $file->getClientOriginalName(),
                'mime' => $file->getClientMimeType(),
                'size' => $file->getSize(),
            ]);
        }

        $this->notifyPlatform(
            'catalogue_setup_request',
            'New catalogue setup request',
            "{$tenant->name} requested automatic catalogue setup"
                .($data['estimated_items'] ?? null ? " (~{$data['estimated_items']} items)" : ''),
            $request,
        );

        return $request->fresh('documents');
    }

    public function listForTenant(Tenant $tenant): array
    {
        return CatalogueSetupRequest::where('tenant_id', $tenant->id)
            ->with('documents')
            ->latest('id')
            ->limit(50)
            ->get()
            ->map(fn (CatalogueSetupRequest $request) => $this->payload($request))
            ->all();
    }

    public function listForPlatform(array $filters = []): array
    {
        $query = CatalogueSetupRequest::query()
            ->with(['tenant', 'requestedBy', 'documents'])
            ->orderByRaw("CASE status WHEN 'submitted' THEN 0 WHEN 'quoted' THEN 1 WHEN 'awaiting_payment' THEN 2 WHEN 'payment_submitted' THEN 3 ELSE 4 END")
            ->orderByDesc('id');

        if (! empty($filters['status'])) {
            $statuses = array_values(array_filter(array_map('trim', explode(',', (string) $filters['status']))));
            count($statuses) > 1
                ? $query->whereIn('status', $statuses)
                : $query->where('status', $statuses[0] ?? $filters['status']);
        }
        if (! empty($filters['search'])) {
            $search = '%'.$filters['search'].'%';
            $query->whereHas('tenant', fn ($tenant) => $tenant->where('name', 'like', $search))
                ->orWhereHas('requestedBy', fn ($user) => $user->where('name', 'like', $search));
        }

        $requests = $query->paginate(20)->withQueryString();

        return [
            'data' => $requests->getCollection()->map(fn (CatalogueSetupRequest $request) => $this->payload($request, true))->all(),
            'meta' => [
                'current_page' => $requests->currentPage(),
                'last_page' => $requests->lastPage(),
                'per_page' => $requests->perPage(),
                'total' => $requests->total(),
            ],
        ];
    }

    public function issueQuote(CatalogueSetupRequest $request, User $admin, float $price, int $setupHours, ?string $note): CatalogueSetupRequest
    {
        $this->assertStatus($request, ['submitted']);

        $request->update([
            'status' => 'quoted',
            'quoted_price' => $price,
            'quoted_setup_hours' => $setupHours,
            'quote_note' => $note,
            'quote_issued_at' => now(),
            'quote_issued_by' => $admin->id,
        ]);

        $this->notifyTenant(
            $request,
            'catalogue_setup_quote',
            'Catalogue setup quote ready',
            'Your catalogue setup quote is KES '.number_format($price, 2)." with an estimated {$setupHours}h setup time. Review and accept it from the catalogue page.",
        );

        return $request->fresh('documents');
    }

    public function acceptQuote(CatalogueSetupRequest $request, User $user): CatalogueSetupRequest
    {
        $this->assertStatus($request, ['quoted']);

        $request->update([
            'status' => 'awaiting_payment',
            'accepted_at' => now(),
        ]);

        $this->notifyPlatform(
            'catalogue_setup_quote_accepted',
            'Catalogue setup quote accepted',
            "{$request->tenant?->name} accepted the catalogue setup quote — awaiting payment",
            $request,
        );

        return $request->fresh('documents');
    }

    public function submitPayment(CatalogueSetupRequest $request, User $user, string $method, ?string $reference): CatalogueSetupRequest
    {
        $this->assertStatus($request, ['awaiting_payment']);

        $request->update([
            'status' => 'payment_submitted',
            'payment_method' => $method,
            'payment_reference' => $reference,
            'payment_submitted_at' => now(),
        ]);

        $this->notifyPlatform(
            'catalogue_setup_payment_submitted',
            'Catalogue setup payment submitted',
            "{$request->tenant?->name} submitted {$method} payment for catalogue setup"
                .($reference ? " (ref {$reference})" : ''),
            $request,
        );

        return $request->fresh('documents');
    }

    public function markPaid(CatalogueSetupRequest $request, User $admin): CatalogueSetupRequest
    {
        $this->assertStatus($request, ['payment_submitted', 'awaiting_payment']);

        $request->update([
            'status' => 'paid',
            'paid_at' => now(),
            'paid_by' => $admin->id,
        ]);

        $this->notifyTenant(
            $request,
            'catalogue_setup_paid',
            'Catalogue setup payment confirmed',
            'Your catalogue setup payment was confirmed. Our team will begin importing your catalogue shortly.',
        );

        return $request->fresh('documents');
    }

    public function start(CatalogueSetupRequest $request, User $admin): CatalogueSetupRequest
    {
        $this->assertStatus($request, ['paid']);

        $request->update([
            'status' => 'in_progress',
            'started_at' => now(),
        ]);

        $this->notifyTenant(
            $request,
            'catalogue_setup_started',
            'Catalogue setup in progress',
            'Your automatic catalogue setup has started. We will let you know when it is complete.',
        );

        return $request->fresh('documents');
    }

    public function complete(CatalogueSetupRequest $request, User $admin): CatalogueSetupRequest
    {
        $this->assertStatus($request, ['in_progress', 'paid']);

        $request->update([
            'status' => 'completed',
            'completed_at' => now(),
        ]);

        $this->notifyTenant(
            $request,
            'catalogue_setup_completed',
            'Catalogue setup complete',
            'Your automatic catalogue setup is complete. Review your products in the catalogue.',
        );

        return $request->fresh('documents');
    }

    public function reject(CatalogueSetupRequest $request, User $admin, ?string $reason): CatalogueSetupRequest
    {
        $this->assertStatus($request, ['submitted', 'quoted', 'awaiting_payment', 'payment_submitted']);

        $request->update([
            'status' => 'rejected',
            'rejected_at' => now(),
            'rejection_reason' => $reason,
        ]);

        $this->notifyTenant(
            $request,
            'catalogue_setup_rejected',
            'Catalogue setup request declined',
            'Your catalogue setup request was declined'.($reason ? ": {$reason}" : '.').' You can submit a new request from the catalogue page.',
        );

        return $request->fresh('documents');
    }

    public function cancel(CatalogueSetupRequest $request, User $user): CatalogueSetupRequest
    {
        $this->assertStatus($request, ['submitted', 'quoted', 'awaiting_payment']);

        $request->update(['status' => 'cancelled', 'cancelled_at' => now()]);

        return $request->fresh('documents');
    }

    public function document(CatalogueSetupRequest $request, CatalogueSetupDocument $document): StreamedResponse
    {
        abort_unless($document->catalogue_setup_request_id === $request->id, 404);
        abort_unless(Storage::disk($document->disk)->exists($document->path), 404);

        return Storage::disk($document->disk)->download($document->path, $document->original_name);
    }

    /** @return array<string, mixed> */
    public function payload(CatalogueSetupRequest $request, bool $withTenant = false): array
    {
        $data = [
            'id' => $request->uuid,
            'status' => $request->status,
            'estimated_items' => $request->estimated_items,
            'notes' => $request->notes,
            'quoted_price' => $request->quoted_price !== null ? (float) $request->quoted_price : null,
            'quoted_setup_hours' => $request->quoted_setup_hours,
            'quote_note' => $request->quote_note,
            'quote_issued_at' => $request->quote_issued_at?->toIso8601String(),
            'accepted_at' => $request->accepted_at?->toIso8601String(),
            'payment_method' => $request->payment_method,
            'payment_reference' => $request->payment_reference,
            'payment_submitted_at' => $request->payment_submitted_at?->toIso8601String(),
            'paid_at' => $request->paid_at?->toIso8601String(),
            'started_at' => $request->started_at?->toIso8601String(),
            'completed_at' => $request->completed_at?->toIso8601String(),
            'rejected_at' => $request->rejected_at?->toIso8601String(),
            'rejection_reason' => $request->rejection_reason,
            'cancelled_at' => $request->cancelled_at?->toIso8601String(),
            'requested_by' => $request->requestedBy?->name,
            'created_at' => $request->created_at?->toIso8601String(),
            'documents' => $request->documents->map(fn (CatalogueSetupDocument $document) => [
                'id' => $document->uuid,
                'name' => $document->original_name,
                'mime' => $document->mime,
                'size' => $document->size,
            ])->all(),
        ];

        if ($withTenant) {
            $data['tenant'] = $request->tenant?->name;
            $data['tenant_id'] = $request->tenant?->uuid;
        }

        return $data;
    }

    /** @param list<string> $allowed */
    private function assertStatus(CatalogueSetupRequest $request, array $allowed): void
    {
        if (! in_array($request->status, $allowed, true)) {
            throw ValidationException::withMessages([
                'request' => ["This request cannot be changed while it is {$request->status}."],
            ]);
        }
    }

    private function notifyPlatform(string $type, string $title, string $body, CatalogueSetupRequest $request): void
    {
        $admins = User::query()
            ->whereHas('roles', fn ($query) => $query
                ->whereNull('user_roles.tenant_id')
                ->whereIn('roles.slug', self::PLATFORM_NOTIFY_ROLES))
            ->get();

        $this->notifications->notify(
            $admins,
            $type,
            $title,
            $body,
            ['event' => 'catalogue_setup', 'request_id' => $request->uuid, 'status' => $request->status],
            $request->tenant_id,
        );
    }

    private function notifyTenant(CatalogueSetupRequest $request, string $type, string $title, string $body): void
    {
        $recipients = collect([$request->requestedBy])->filter();
        $admins = User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $request->tenant_id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $request->tenant_id)
                ->whereIn('roles.slug', self::TENANT_ADMIN_ROLES))
            ->get();

        $this->notifications->notify(
            $recipients->merge($admins)->unique('id'),
            $type,
            $title,
            $body,
            ['event' => 'catalogue_setup', 'request_id' => $request->uuid, 'status' => $request->status],
            $request->tenant_id,
        );
    }
}
