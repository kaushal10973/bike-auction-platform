import { EventEmitter } from "node:events";
import crypto from "node:crypto";
import { hashPassword, verifyPassword } from "./auth.js";

const MIN_INCREMENT = 100;
const EXTENSION_WINDOW_MS = 30_000;
const EXTENSION_MS = 30_000;

export class AuctionStore extends EventEmitter {
  constructor({ now = () => Date.now() } = {}) {
    super();
    this.now = now;
    this.users = new Map();
    this.auctions = new Map();
    this.bids = new Map();
    this.audit = [];
    this.seed();
  }

  seed() {
    const admin = this.createUser({ name: "Admin", email: "admin@bike.local", password: "AdminPass123!", role: "admin" });
    const buyer = this.createUser({ name: "Demo Buyer", email: "buyer@bike.local", password: "BuyerPass123!", role: "buyer" });
    const start = this.now() - 60_000;
    this.createAuction(admin.id, {
      title: "2021 Royal Enfield Interceptor 650",
      description: "Single-owner twin with full service history and clean documents.",
      imageUrl: "https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=1400&q=80",
      make: "Royal Enfield",
      model: "Interceptor 650",
      year: 2021,
      odometerKm: 11800,
      location: "Bengaluru",
      reservePrice: 4100,
      startPrice: 3000,
      startsAt: start,
      endsAt: this.now() + 20 * 60_000
    });
    this.createAuction(admin.id, {
      title: "2019 KTM Duke 390",
      description: "Performance commuter, recently serviced, minor cosmetic wear.",
      imageUrl: "https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?auto=format&fit=crop&w=1400&q=80",
      make: "KTM",
      model: "Duke 390",
      year: 2019,
      odometerKm: 22500,
      location: "Pune",
      reservePrice: 2600,
      startPrice: 1800,
      startsAt: start,
      endsAt: this.now() + 11 * 60_000
    });
    this.createAuction(buyer.id, {
      title: "2020 Yamaha MT-15",
      description: "Lightweight street bike with insurance valid through the year.",
      imageUrl: "https://images.unsplash.com/photo-1609630875171-b1321377ee65?auto=format&fit=crop&w=1400&q=80",
      make: "Yamaha",
      model: "MT-15",
      year: 2020,
      odometerKm: 17450,
      location: "Delhi",
      reservePrice: 1900,
      startPrice: 1400,
      startsAt: this.now() + 3 * 60_000,
      endsAt: this.now() + 28 * 60_000
    });
  }

  createUser({ name, email, password, role = "buyer" }) {
    const normalizedEmail = email.trim().toLowerCase();
    if ([...this.users.values()].some((u) => u.email === normalizedEmail)) {
      throw httpError(409, "Email is already registered");
    }
    const user = {
      id: crypto.randomUUID(),
      name: name.trim(),
      email: normalizedEmail,
      passwordHash: hashPassword(password),
      role,
      createdAt: this.now()
    };
    this.users.set(user.id, user);
    this.record("user.created", user.id, { email: user.email, role });
    return sanitizeUser(user);
  }

  authenticate(email, password) {
    const user = [...this.users.values()].find((candidate) => candidate.email === email.trim().toLowerCase());
    if (!user || !verifyPassword(password, user.passwordHash)) throw httpError(401, "Invalid email or password");
    return sanitizeUser(user);
  }

  getUser(id) {
    const user = this.users.get(id);
    return user ? sanitizeUser(user) : null;
  }

  createAuction(actorId, input) {
    const auction = {
      id: crypto.randomUUID(),
      title: input.title.trim(),
      description: input.description.trim(),
      imageUrl: input.imageUrl,
      make: input.make,
      model: input.model,
      year: Number(input.year),
      odometerKm: Number(input.odometerKm),
      location: input.location,
      reservePrice: Number(input.reservePrice),
      startPrice: Number(input.startPrice),
      startsAt: Number(input.startsAt),
      endsAt: Number(input.endsAt),
      status: "scheduled",
      sellerId: actorId,
      createdAt: this.now(),
      updatedAt: this.now()
    };
    validateAuction(auction);
    this.auctions.set(auction.id, auction);
    this.bids.set(auction.id, []);
    this.refreshLifecycle(auction.id);
    this.record("auction.created", actorId, { auctionId: auction.id });
    this.emitChange("auction.created", auction.id);
    return this.getAuction(auction.id);
  }

  listAuctions({ status } = {}) {
    for (const id of this.auctions.keys()) this.refreshLifecycle(id);
    return [...this.auctions.values()]
      .filter((auction) => !status || auction.status === status)
      .sort((a, b) => a.endsAt - b.endsAt)
      .map((auction) => this.decorateAuction(auction));
  }

  getAuction(id) {
    this.refreshLifecycle(id);
    const auction = this.auctions.get(id);
    if (!auction) throw httpError(404, "Auction not found");
    return this.decorateAuction(auction);
  }

  placeBid(auctionId, userId, amount) {
    const auction = this.auctions.get(auctionId);
    if (!auction) throw httpError(404, "Auction not found");
    this.refreshLifecycle(auctionId);
    if (auction.status !== "live") throw httpError(409, "Auction is not accepting bids");
    if (auction.sellerId === userId) throw httpError(403, "Sellers cannot bid on their own auction");

    const numericAmount = Number(amount);
    const current = this.currentBid(auctionId);
    const minimum = current ? current.amount + MIN_INCREMENT : auction.startPrice;
    if (!Number.isFinite(numericAmount) || numericAmount < minimum) {
      throw httpError(422, `Bid must be at least ${minimum}`);
    }

    const bid = {
      id: crypto.randomUUID(),
      auctionId,
      userId,
      bidderName: this.getUser(userId).name,
      amount: numericAmount,
      placedAt: this.now()
    };
    this.bids.get(auctionId).push(bid);
    if (auction.endsAt - this.now() <= EXTENSION_WINDOW_MS) auction.endsAt += EXTENSION_MS;
    auction.updatedAt = this.now();
    this.record("bid.placed", userId, { auctionId, bidId: bid.id, amount: numericAmount });
    this.emitChange("bid.placed", auctionId);
    return this.getAuction(auctionId);
  }

  updateAuctionStatus(auctionId, actorId, status) {
    const actor = this.getUser(actorId);
    if (actor?.role !== "admin") throw httpError(403, "Admin role required");
    const auction = this.auctions.get(auctionId);
    if (!auction) throw httpError(404, "Auction not found");
    if (!["scheduled", "live", "paused", "closed", "cancelled"].includes(status)) throw httpError(422, "Invalid status");
    auction.status = status;
    auction.updatedAt = this.now();
    this.record("auction.status_changed", actorId, { auctionId, status });
    this.emitChange("auction.status_changed", auctionId);
    return this.getAuction(auctionId);
  }

  metrics() {
    const auctions = this.listAuctions();
    return {
      users_total: this.users.size,
      auctions_total: auctions.length,
      auctions_live: auctions.filter((a) => a.status === "live").length,
      bids_total: [...this.bids.values()].reduce((sum, bids) => sum + bids.length, 0),
      audit_events_total: this.audit.length
    };
  }

  refreshLifecycle(id) {
    const auction = this.auctions.get(id);
    if (!auction || ["paused", "closed", "cancelled"].includes(auction.status)) return;
    const time = this.now();
    const nextStatus = time < auction.startsAt ? "scheduled" : time <= auction.endsAt ? "live" : "closed";
    if (auction.status !== nextStatus) {
      auction.status = nextStatus;
      auction.updatedAt = time;
      this.record("auction.lifecycle", "system", { auctionId: id, status: nextStatus });
      this.emitChange("auction.lifecycle", id);
    }
  }

  decorateAuction(auction) {
    const bidList = this.bids.get(auction.id) ?? [];
    const current = this.currentBid(auction.id);
    return {
      ...auction,
      currentBid: current?.amount ?? null,
      winningBidderName: current?.bidderName ?? null,
      minimumNextBid: current ? current.amount + MIN_INCREMENT : auction.startPrice,
      bidCount: bidList.length,
      bids: bidList.slice(-8).reverse(),
      reserveMet: Boolean(current && current.amount >= auction.reservePrice)
    };
  }

  currentBid(auctionId) {
    return (this.bids.get(auctionId) ?? []).at(-1);
  }

  record(type, actorId, metadata) {
    this.audit.push({ id: crypto.randomUUID(), type, actorId, metadata, at: this.now() });
  }

  emitChange(type, auctionId) {
    this.emit("change", { type, auctionId, at: this.now() });
  }
}

function validateAuction(auction) {
  if (!auction.title || !auction.description) throw httpError(422, "Title and description are required");
  if (auction.year < 1980 || auction.year > new Date().getFullYear() + 1) throw httpError(422, "Year is out of range");
  if (auction.startPrice <= 0 || auction.reservePrice < auction.startPrice) throw httpError(422, "Reserve must be at least the start price");
  if (auction.endsAt <= auction.startsAt) throw httpError(422, "Auction end must be after start");
}

function sanitizeUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt };
}

export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}
