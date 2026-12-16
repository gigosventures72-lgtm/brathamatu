<?php

namespace App\Services\Finance;

use App\Models\Payment;
use App\Models\PayoutBatch;
use App\Models\StocktakeJob;
use App\Models\StocktakeSettlementEvent;
use App\Models\User;

final class SettlementLifecycleService
{
    public function recordPayment(Payment $payment, ?User $actor = null): StocktakeSettlementEvent
    {
        return StocktakeSettlementEvent::query()->updateOrCreate(
            [
                'entity_type' => 'payment',
                'entity_id' => $payment->uuid,
                'event' => 'payment_'.$payment->status,
            ],
            [
                'tenant_id' => $payment->tenant_id,
                'job_id' => $payment->job_id,
                'status' => $payment->status,
                'currency' => $payment->currency,
                'amount' => $payment->amount,
                'actor_id' => $actor instanceof User ? $actor->id : null,
                'metadata' => [
                    'purpose' => $payment->purpose,
                    'method' => $payment->method,
                    'provider' => $payment->provider,
                    'idempotency_key' => $payment->idempotency_key,
                ],
            ],
        );
    }

    public function recordPayout(PayoutBatch $batch, string $status, User $actor): StocktakeSettlementEvent
    {
        $jobId = $batch->payouts()->value('job_id');
        $tenantId = $jobId
            ? StocktakeJob::withoutGlobalScope('tenant')->whereKey($jobId)->value('tenant_id')
            : null;

        return StocktakeSettlementEvent::query()->updateOrCreate(
            [
                'entity_type' => 'payout_batch',
                'entity_id' => $batch->uuid,
                'event' => 'payout_'.$status,
            ],
            [
                'tenant_id' => $tenantId,
                'job_id' => $jobId,
                'status' => $status,
                'currency' => $batch->currency,
                'amount' => $batch->total_amount,
                'actor_id' => $actor->id,
                'metadata' => [
                    'payout_count' => $batch->payout_count,
                    'prepared_by' => $batch->prepared_by,
                    'approved_by' => $batch->approved_by,
                ],
            ],
        );
    }

    public function timeline(?int $tenantId = null, ?int $jobId = null, int $limit = 100): array
    {
        $query = StocktakeSettlementEvent::query()->latest('created_at');
        if ($tenantId !== null) {
            $query->where('tenant_id', $tenantId);
        }
        if ($jobId !== null) {
            $query->where('job_id', $jobId);
        }

        return $query->limit($limit)->get()->map(fn (StocktakeSettlementEvent $event): array => [
            'id' => $event->uuid,
            'tenant_id' => $event->tenant_id,
            'job_id' => $event->job_id,
            'entity_type' => $event->entity_type,
            'entity_id' => $event->entity_id,
            'event' => $event->event,
            'status' => $event->status,
            'currency' => $event->currency,
            'amount' => (float) $event->amount,
            'actor_id' => $event->actor_id,
            'metadata' => $event->metadata,
            'created_at' => $event->created_at?->toIso8601String(),
        ])->all();
    }
}
