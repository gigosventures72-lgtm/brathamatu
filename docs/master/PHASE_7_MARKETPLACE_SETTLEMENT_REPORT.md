# Phase 7 — Marketplace and financial settlement

## Status

**Passed.**

The managed marketplace and financial settlement engine is already implemented through quotes,
deposits, signed provider callbacks, double-entry ledger posting, refunds, reconciliation and
maker-checker payout batches. Phase 7 validates and records this existing implementation rather than
duplicating financial workflows.

## Verified scope

- Stocktake request, scope and quote issuance.
- Configurable deposit requirements and tenant acceptance.
- Deposit and balance payments with idempotency keys.
- Signed M-Pesa/card callback handling and sandbox-only simulation.
- Manual/bank finance verification.
- Append-safe settlement lifecycle events for payment and payout status transitions.
- Double-entry ledger postings and trial balance.
- Statement-to-payment/ledger reconciliation with matched and variance states.
- Refund approval and balanced reversal postings.
- Payout preparation, maker-checker approval and sandbox processing.
- Payout completion and job closure.
- Recurring stocktake schedules and occurrence generation.

## Verification

| Check | Result |
|---|---|
| Finance and payout suites | Passed: 12 tests, 160 assertions |
| Marketplace quote/schedule/finance/payout cross-suite | Passed: 25 tests, 338 assertions |
| Lovable frontend build | Passed |
| Signed callback | Existing signed callback/idempotency tests remained passing |
| Ledger trial balance | Existing balanced trial-balance assertions remained passing |
| Payout maker-checker | Existing self-approval rejection, approval and processing tests remained passing |
| Reconciliation | Existing matched/variance reconciliation tests remained passing |

## Exit gates

- Payouts cannot be prepared before `completion_confirmed`.
- Payout approval requires a checker other than the preparer.
- Payment callbacks are signed, amount/currency checked and idempotently replayable.
- Ledger journals balance and refunds/reversals use append-safe reversal mechanics.
- Sandbox money flows only; no live provider credential or production payout action was activated.
