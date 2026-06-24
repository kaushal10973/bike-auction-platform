import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createToken, parseCookies, parseToken } from "./auth.js";
import { AuctionStore, httpError } from "./store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", "public");
const PORT = Number(process.env.PORT ?? 3000);
const SESSION_SECRET = process.env.SESSION_SECRET ?? "dev-secret-change-me";
const store = new AuctionStore();
const clients = new Set();
const startedAt = Date.now();

setInterval(() => {
  store.listAuctions();
  broadcast({ type: "heartbeat" });
}, 5000).unref();

store.on("change", (event) => broadcast(event));

const server = http.createServer(async (req, res) => {
  const requestId = cryptoRandomId();
  const start = Date.now();
  try {
    await route(req, res, requestId);
  } catch (error) {
    sendError(res, error);
  } finally {
    const durationMs = Date.now() - start;
    log("http.request", {
      requestId,
      method: req.method,
      path: new URL(req.url, "http://localhost").pathname,
      status: res.statusCode,
      durationMs
    });
  }
});

async function route(req, res, requestId) {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/healthz") return json(res, 200, { ok: true, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) });
  if (url.pathname === "/metrics") return metrics(res);
  if (url.pathname === "/events") return events(req, res);

  if (url.pathname.startsWith("/api/")) return api(req, res, url, requestId);
  return staticAsset(req, res, url.pathname);
}

async function api(req, res, url) {
  if (req.method === "POST" && url.pathname === "/api/register") {
    const body = await readBody(req);
    const user = store.createUser({ ...body, role: "buyer" });
    return setSession(res, user);
  }
  if (req.method === "POST" && url.pathname === "/api/login") {
    const body = await readBody(req);
    const user = store.authenticate(body.email, body.password);
    return setSession(res, user);
  }
  if (req.method === "POST" && url.pathname === "/api/logout") {
    res.setHeader("Set-Cookie", "session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
    return json(res, 200, { ok: true });
  }
  if (req.method === "GET" && url.pathname === "/api/me") return json(res, 200, { user: currentUser(req) });
  if (req.method === "GET" && url.pathname === "/api/auctions") {
    return json(res, 200, { auctions: store.listAuctions({ status: url.searchParams.get("status") || undefined }) });
  }
  if (req.method === "GET" && url.pathname.match(/^\/api\/auctions\/[^/]+$/)) {
    return json(res, 200, { auction: store.getAuction(url.pathname.split("/").at(-1)) });
  }

  const user = requireUser(req);
  if (req.method === "POST" && url.pathname === "/api/auctions") {
    requireAdmin(user);
    return json(res, 201, { auction: store.createAuction(user.id, await readBody(req)) });
  }
  if (req.method === "POST" && url.pathname.match(/^\/api\/auctions\/[^/]+\/bids$/)) {
    const auctionId = url.pathname.split("/").at(-2);
    const body = await readBody(req);
    return json(res, 201, { auction: store.placeBid(auctionId, user.id, body.amount) });
  }
  if (req.method === "PATCH" && url.pathname.match(/^\/api\/auctions\/[^/]+\/status$/)) {
    const auctionId = url.pathname.split("/").at(-2);
    const body = await readBody(req);
    return json(res, 200, { auction: store.updateAuctionStatus(auctionId, user.id, body.status) });
  }
  throw httpError(404, "Route not found");
}

function currentUser(req) {
  const token = parseCookies(req.headers.cookie).session;
  const payload = parseToken(token, SESSION_SECRET);
  return payload ? store.getUser(payload.sub) : null;
}

function requireUser(req) {
  const user = currentUser(req);
  if (!user) throw httpError(401, "Authentication required");
  return user;
}

function requireAdmin(user) {
  if (user.role !== "admin") throw httpError(403, "Admin role required");
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (Buffer.concat(chunks).length > 1024 * 1024) throw httpError(413, "Request body too large");
  const text = Buffer.concat(chunks).toString("utf8") || "{}";
  try {
    return JSON.parse(text);
  } catch {
    throw httpError(400, "Invalid JSON body");
  }
}

function setSession(res, user) {
  const token = createToken(user, SESSION_SECRET);
  res.setHeader("Set-Cookie", `session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`);
  return json(res, 200, { user });
}

function events(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive"
  });
  const client = { res };
  clients.add(client);
  res.write(`data: ${JSON.stringify({ type: "connected", at: Date.now() })}\n\n`);
  req.on("close", () => clients.delete(client));
}

function broadcast(event) {
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of clients) client.res.write(payload);
}

function metrics(res) {
  const values = store.metrics();
  const body = Object.entries(values)
    .map(([name, value]) => `${name} ${value}`)
    .join("\n");
  res.writeHead(200, { "Content-Type": "text/plain; version=0.0.4" });
  res.end(`${body}\n`);
}

function staticAsset(req, res, pathname) {
  const file = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = path.resolve(publicDir, file);
  if (!resolved.startsWith(publicDir)) throw httpError(403, "Forbidden");
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) throw httpError(404, "Not found");
  const contentType = resolved.endsWith(".css") ? "text/css" : resolved.endsWith(".js") ? "text/javascript" : "text/html";
  res.writeHead(200, { "Content-Type": contentType, "X-Content-Type-Options": "nosniff" });
  fs.createReadStream(resolved).pipe(res);
}

function json(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, error) {
  const status = error.status ?? 500;
  if (status >= 500) log("http.error", { message: error.message, stack: error.stack });
  json(res, status, { error: { message: status >= 500 ? "Internal server error" : error.message } });
}

function log(event, fields) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), event, ...fields }));
}

function cryptoRandomId() {
  return Math.random().toString(36).slice(2, 10);
}

if (process.env.NODE_ENV !== "test") {
  server.listen(PORT, () => log("server.started", { port: PORT }));
}

export { server, store };
