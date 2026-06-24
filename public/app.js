const state = {
  user: null,
  auctions: [],
  selectedId: null,
  view: "buyer"
};

const $ = (selector) => document.querySelector(selector);
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const time = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" });

boot();

async function boot() {
  bindEvents();
  connectEvents();
  await refreshMe();
  await refreshAuctions();
}

function bindEvents() {
  $("#buyerTab").addEventListener("click", () => switchView("buyer"));
  $("#adminTab").addEventListener("click", () => switchView("admin"));
  $("#logoutButton").addEventListener("click", logout);
  $("#loginForm").addEventListener("submit", (event) => submitAuth(event, "/api/login"));
  $("#registerForm").addEventListener("submit", (event) => submitAuth(event, "/api/register"));
  $("#auctionForm").addEventListener("submit", createAuction);
}

function connectEvents() {
  const stream = new EventSource("/events");
  stream.onopen = () => ($("#connectionState").textContent = "Realtime connected");
  stream.onerror = () => ($("#connectionState").textContent = "Reconnecting");
  stream.onmessage = async () => {
    await refreshAuctions(false);
  };
}

async function submitAuth(event, path) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.target));
  const response = await api(path, { method: "POST", body: payload });
  state.user = response.user;
  await refreshAuctions();
  render();
}

async function logout() {
  await api("/api/logout", { method: "POST" });
  state.user = null;
  render();
}

async function refreshMe() {
  const response = await api("/api/me");
  state.user = response.user;
  render();
}

async function refreshAuctions(shouldRender = true) {
  const response = await api("/api/auctions");
  state.auctions = response.auctions;
  if (!state.selectedId && state.auctions.length) state.selectedId = state.auctions[0].id;
  if (shouldRender) render();
  else {
    renderAuctions();
    renderDetail();
    renderAdmin();
  }
}

async function createAuction(event) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.target));
  const startsAt = Date.now() + Number(values.startsInMinutes) * 60_000;
  const endsAt = startsAt + Number(values.durationMinutes) * 60_000;
  await api("/api/auctions", {
    method: "POST",
    body: { ...values, startsAt, endsAt }
  });
  event.target.reset();
  toast("Auction created");
  await refreshAuctions();
}

async function placeBid(auctionId) {
  const input = $(`#bid-${auctionId}`);
  await api(`/api/auctions/${auctionId}/bids`, { method: "POST", body: { amount: Number(input.value) } });
  toast("Bid placed");
  await refreshAuctions();
}

async function setStatus(auctionId, status) {
  await api(`/api/auctions/${auctionId}/status`, { method: "PATCH", body: { status } });
  toast(`Auction ${status}`);
  await refreshAuctions();
}

function switchView(view) {
  state.view = view;
  render();
}

function render() {
  $("#authPanel").classList.toggle("hidden", Boolean(state.user));
  $("#buyerView").classList.toggle("hidden", state.view !== "buyer");
  $("#adminView").classList.toggle("hidden", state.view !== "admin");
  $("#buyerTab").classList.toggle("active", state.view === "buyer");
  $("#adminTab").classList.toggle("active", state.view === "admin");
  $("#adminTab").disabled = state.user?.role !== "admin";
  $("#logoutButton").classList.toggle("hidden", !state.user);
  $("#userState").textContent = state.user ? `${state.user.name} · ${state.user.role}` : "Guest";
  if (state.view === "admin" && state.user?.role !== "admin") state.view = "buyer";
  renderAuctions();
  renderDetail();
  renderAdmin();
}

function renderAuctions() {
  $("#auctionList").innerHTML = state.auctions.map((auction) => `
    <article class="auction-card">
      <img src="${escapeHtml(auction.imageUrl)}" alt="${escapeHtml(auction.title)}" />
      <div class="auction-body">
        <div class="card-head">
          <div>
            <h2>${escapeHtml(auction.title)}</h2>
            <p>${escapeHtml(auction.description)}</p>
          </div>
          <span class="badge">${auction.status}</span>
        </div>
        <div class="meta">
          <span class="badge">${auction.year}</span>
          <span class="badge">${escapeHtml(auction.location)}</span>
          <span class="badge">${auction.odometerKm.toLocaleString()} km</span>
          <span class="badge">${auction.bidCount} bids</span>
        </div>
        <div>
          <div class="price">${money.format(auction.currentBid ?? auction.startPrice)}</div>
          <small>${auction.reserveMet ? "Reserve met" : `Reserve ${money.format(auction.reservePrice)}`} · ends ${time.format(auction.endsAt)}</small>
        </div>
        <button data-select="${auction.id}">Inspect and bid</button>
      </div>
    </article>
  `).join("");
  document.querySelectorAll("[data-select]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedId = button.dataset.select;
      renderDetail();
    });
  });
}

function renderDetail() {
  const auction = state.auctions.find((item) => item.id === state.selectedId);
  if (!auction) {
    $("#detailPanel").innerHTML = "<div class='detail-content'><p>No auctions yet.</p></div>";
    return;
  }
  const canBid = state.user && auction.status === "live";
  $("#detailPanel").innerHTML = `
    <img class="detail-hero" src="${escapeHtml(auction.imageUrl)}" alt="${escapeHtml(auction.title)}" />
    <div class="detail-content">
      <span class="badge">${auction.make} ${auction.model}</span>
      <h2>${escapeHtml(auction.title)}</h2>
      <p>${escapeHtml(auction.description)}</p>
      <div class="price">${money.format(auction.currentBid ?? auction.startPrice)}</div>
      <small>Minimum next bid ${money.format(auction.minimumNextBid)}</small>
      <div class="bid-row">
        <input id="bid-${auction.id}" type="number" min="${auction.minimumNextBid}" value="${auction.minimumNextBid}" ${canBid ? "" : "disabled"} />
        <button id="placeBid" ${canBid ? "" : "disabled"}>Place bid</button>
      </div>
      <div class="bid-history">
        <strong>Recent bids</strong>
        ${auction.bids.length ? auction.bids.map((bid) => `<div><span>${escapeHtml(bid.bidderName)}</span><strong>${money.format(bid.amount)}</strong></div>`).join("") : "<p>No bids yet.</p>"}
      </div>
    </div>
  `;
  $("#placeBid")?.addEventListener("click", () => placeBid(auction.id));
}

function renderAdmin() {
  $("#adminList").innerHTML = state.auctions.map((auction) => `
    <article class="admin-item">
      <div class="card-head">
        <div>
          <h2>${escapeHtml(auction.title)}</h2>
          <small>${auction.status} · ${auction.bidCount} bids · ${money.format(auction.currentBid ?? auction.startPrice)}</small>
        </div>
        <span class="badge">${auction.reserveMet ? "reserve met" : "reserve open"}</span>
      </div>
      <div class="admin-actions">
        <button class="warn" data-status="${auction.id}:paused">Pause</button>
        <button data-status="${auction.id}:live">Resume</button>
        <button data-status="${auction.id}:closed">Close</button>
        <button class="danger" data-status="${auction.id}:cancelled">Cancel</button>
      </div>
    </article>
  `).join("");
  document.querySelectorAll("[data-status]").forEach((button) => {
    button.addEventListener("click", () => {
      const [auctionId, status] = button.dataset.status.split(":");
      setStatus(auctionId, status);
    });
  });
}

async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json();
  if (!response.ok) {
    toast(payload.error?.message ?? "Request failed");
    throw new Error(payload.error?.message ?? "Request failed");
  }
  return payload;
}

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("visible");
  setTimeout(() => node.classList.remove("visible"), 2400);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
