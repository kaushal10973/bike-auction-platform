# Assumptions and Trade-Offs

## Assumptions

- Prices are shown in USD for the reference implementation.
- Every auction is for one used motorcycle and has one seller.
- Administrators create listings after offline seller and document verification.
- Payment, escrow, logistics, and ownership transfer are out of scope.
- Server-Sent Events are sufficient for real-time updates because clients only need server push.
- Demo data and demo credentials are acceptable for local evaluation.

## Trade-Offs

- In-memory persistence keeps the project self-contained and easy to run, but it is not durable. The architecture document describes the PostgreSQL replacement path.
- The UI is implemented with vanilla JavaScript to avoid dependency installation. A larger team could move it to React or Vue once component reuse becomes valuable.
- Session cookies are signed but not encrypted. They contain minimal identity claims and expire after eight hours.
- Lifecycle transitions are refreshed in the web process. Production should move this to a durable worker.
- Tests focus on high-value domain rules rather than broad UI automation due to the dependency-light constraint.
