# Phase 5 — Initial industry POS experiences

## Status

**Passed.**

Phase 5 uses the shared POS transaction core and adds profile-specific terminal layouts and sale
context validation for the first five prioritised industries.

## Implemented

- Profile registry for general, retail, restaurant, wholesale, salon, hardware, pharmacy, hotel and fuel.
- Terminal profile, cart mode and profile settings fields.
- Profile-specific sale context:
  - Retail: standard basket.
  - Restaurant: table reference.
  - Wholesale: customer reference and delivery mode.
  - Salon: customer reference and service type.
  - Hardware: measurement unit.
- Shared POS UI controls for profile and cart mode selection.
- Restaurant table reference field in the POS terminal context.
- Persisted sale profile context for audit and replay.
- Profile/cart-mode compatibility validation at the Laravel API boundary.

## Verification

| Check | Result |
|---|---|
| Full POS feature suite | Passed: 15 tests, 225 assertions |
| Lovable frontend build | Passed |
| Terminal profile browser UI | Passed; profile and cart-mode options rendered |
| Restaurant terminal creation | Passed after the Lovable profile-settings schema was corrected |
| Restaurant POS terminal | Passed; `restaurant · table` profile and Table reference field rendered |
| Profile simulation | Passed in backend tests for retail, restaurant, wholesale, salon and hardware |
| Missing restaurant table context | Passed; sale was rejected with a profile-context validation error |

## Exit gates

- The five prioritised profiles share the existing POS transaction core.
- No duplicated checkout, inventory, receipt or payment implementation was introduced.
- Profile-specific fields are validated on the server and stored with completed sales.

No production migration, seed, deployment or live-provider action was performed.
