# TorqueBid Bike Auction Platform

TorqueBid is a production-shaped reference implementation for live used motorcycle auctions. Registered buyers can bid on multiple simultaneous auctions, and administrators can create, pause, resume, close, and cancel listings.

## Quick Start

Requirements: Node.js 20 or newer.

```bash
npm install
npm test
npm start
```

Open `http://localhost:3000`.

Demo accounts:

- Buyer: `buyer@bike.local` / `BuyerPass123!`
- Admin: `admin@bike.local` / `AdminPass123!`

## Features

- Secure registration and login with scrypt password hashing and signed HTTP-only session cookies.
- Multiple simultaneous auctions with scheduled, live, paused, closed, and cancelled lifecycle states.
- Real-time auction refresh using Server-Sent Events.
- Minimum bid increments, reserve price visibility, seller self-bid prevention, and anti-sniping time extension.
- Administrator workflow for creating auctions and changing lifecycle state.
- Structured JSON request logs, health endpoint, and Prometheus-style metrics endpoint.
- Automated domain tests for bidding, lifecycle authorization, and auction extension rules.

## API

- `POST /api/register`
- `POST /api/login`
- `POST /api/logout`
- `GET /api/me`
- `GET /api/auctions?status=live`
- `GET /api/auctions/:id`
- `POST /api/auctions` admin only
- `POST /api/auctions/:id/bids` authenticated buyer
- `PATCH /api/auctions/:id/status` admin only
- `GET /events`
- `GET /healthz`
- `GET /metrics`

## Configuration

Environment variables:

- `PORT`: HTTP port, default `3000`.
- `SESSION_SECRET`: HMAC secret for session cookies. Required to be a strong random value in production.

## Test

```bash
npm test
```

The tests use Node's built-in test runner and do not require external services.
