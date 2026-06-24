# Architecture and Design

## System Overview

TorqueBid is split into three layers:

- Browser client: vanilla JavaScript UI, responsive CSS, and EventSource for live updates.
- HTTP API: Node.js server with REST endpoints, signed session cookies, validation, structured logging, and static asset serving.
- Domain store: an explicit auction repository that owns users, auctions, bids, audit events, lifecycle transitions, and metrics.

The current implementation uses an in-memory store to keep the submission self-contained. The store is deliberately isolated so it can be replaced by PostgreSQL plus Redis Streams or Kafka without changing the UI contract.

## Auction Lifecycle

Auctions move through:

- `scheduled`: starts in the future.
- `live`: accepts bids.
- `paused`: admin hold state for fraud, seller verification, or operational issues.
- `closed`: bidding ended.
- `cancelled`: terminal administrative cancellation.

Lifecycle is refreshed on reads and through a lightweight interval. In production, this would move to a durable scheduler or queue worker to avoid depending on web process timers.

## Real-Time Bidding

The platform uses Server-Sent Events for fan-out and ordinary POST requests for bid placement. This is a pragmatic choice for auction updates because the server is the only writer to clients. If later requirements need chat, bidder presence, or duplex negotiation, the same event contract can move to WebSockets.

Bid placement is validated server-side:

- user must be authenticated;
- auction must be live;
- seller cannot bid on own listing;
- amount must satisfy the minimum increment;
- bids in the final 30 seconds extend the auction by 30 seconds.

In a distributed production deployment, bid placement should be guarded by a database transaction or optimistic compare-and-swap on the auction's current price version. That prevents race conditions under concurrent bids.

## Security

Implemented:

- scrypt password hashing;
- signed HTTP-only cookies;
- role-based authorization for admin operations;
- SameSite cookies;
- JSON body size limit;
- static path traversal protection;
- generic 500 responses;
- output escaping in the UI.

Production additions:

- TLS termination and HSTS;
- CSRF tokens or double-submit cookie for unsafe methods;
- rate limiting on auth and bid endpoints;
- stronger password policy and breached-password checks;
- audit log persistence;
- secret management through a platform vault;
- CAPTCHA or risk scoring for abuse-prone flows.

## Observability

Implemented:

- `GET /healthz` for liveness;
- `GET /metrics` with Prometheus-style counters and gauges;
- structured JSON logs with request id, method, path, status, and latency;
- domain audit events for users, bids, and auction lifecycle changes.

Production additions:

- OpenTelemetry traces around API handlers and bid transactions;
- RED metrics: request rate, errors, duration;
- auction-specific SLOs such as bid acceptance latency and event fan-out delay;
- alerting on error budget burn, failed bid spikes, SSE disconnect spikes, and lifecycle worker lag.

## Scalability

Recommended production topology:

- CDN for static assets.
- API pods behind a load balancer.
- PostgreSQL for users, auctions, bids, and audit trails.
- Redis for short-lived sessions, rate limits, and SSE/WebSocket fan-out.
- Queue worker for lifecycle transitions, notifications, and settlement workflows.
- Object storage for motorcycle photos and inspection reports.

The API contract is intentionally stateless except for the store, so horizontal scaling is straightforward once persistence and pub/sub are externalized.

## Data Model

Core entities:

- User: id, name, email, passwordHash, role, createdAt.
- Auction: id, motorcycle details, prices, start/end timestamps, status, sellerId.
- Bid: id, auctionId, userId, bidderName, amount, placedAt.
- AuditEvent: id, type, actorId, metadata, at.

Indexes needed in PostgreSQL:

- users(email) unique;
- auctions(status, ends_at);
- bids(auction_id, placed_at);
- audit_events(type, at).
