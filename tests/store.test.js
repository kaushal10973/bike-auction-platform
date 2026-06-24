import test from "node:test";
import assert from "node:assert/strict";
import { AuctionStore } from "../src/store.js";

test("accepts valid bids and enforces minimum increments", () => {
  let now = 1_000_000;
  const store = new AuctionStore({ now: () => now });
  const buyer = store.createUser({ name: "Ava", email: "ava@example.com", password: "Password123!" });
  const auction = store.listAuctions({ status: "live" })[0];

  const updated = store.placeBid(auction.id, buyer.id, auction.minimumNextBid);

  assert.equal(updated.currentBid, auction.minimumNextBid);
  assert.equal(updated.bidCount, 1);
  assert.throws(() => store.placeBid(auction.id, buyer.id, auction.minimumNextBid), /Bid must be at least/);
});

test("extends auction when a bid arrives near close", () => {
  let now = 1_000_000;
  const store = new AuctionStore({ now: () => now });
  const admin = store.authenticate("admin@bike.local", "AdminPass123!");
  const buyer = store.createUser({ name: "Mina", email: "mina@example.com", password: "Password123!" });
  const auction = store.createAuction(admin.id, {
    title: "Close clock bike",
    description: "Auction ending soon.",
    imageUrl: "https://example.com/bike.jpg",
    make: "Honda",
    model: "CB",
    year: 2020,
    odometerKm: 2000,
    location: "Mumbai",
    reservePrice: 2000,
    startPrice: 1000,
    startsAt: now - 1000,
    endsAt: now + 20_000
  });

  const updated = store.placeBid(auction.id, buyer.id, 1000);

  assert.equal(updated.endsAt, auction.endsAt + 30_000);
});

test("requires admin role to change lifecycle state", () => {
  const store = new AuctionStore({ now: () => 1_000_000 });
  const buyer = store.authenticate("buyer@bike.local", "BuyerPass123!");
  const auction = store.listAuctions()[0];

  assert.throws(() => store.updateAuctionStatus(auction.id, buyer.id, "cancelled"), /Admin role required/);
});
