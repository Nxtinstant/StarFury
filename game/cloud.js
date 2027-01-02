// Online account + live settings: Google sign-in (through Auth0), the game server's live settings, leaderboard and announcements.
// Everything here fails quietly: with no internet or no server the game just plays with its normal settings.

const AUTH0_DOMAIN = "dev-ob57qn1o43u32i5p.us.auth0.com";
const AUTH0_CLIENT_ID = "UU1YqFgHDDzjdodCPV4eehHHW6pS5tK8";          // not a secret (it is in every sign-in address)
const SERVER = "aHR0cHM6Ly9ueHRpbnN0YW50LXJlYWx5Zm9ybmV4dC5oZi5zcGFjZQ==";   // the game server
const BASE = (globalThis.SF_SERVER || atob(SERVER)).replace(/\/+$/, "");
const KEY = "sf_auth";
const REDIRECT = () => location.origin + location.pathname;

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const claimsOf = (jwt) => { try { return JSON.parse(decodeURIComponent(escape(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))))); } catch (_) { return null; } };
const store = { get() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (_) { return null; } }, set(v) { try { v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); } catch (_) {} } };

const DEFAULT = {
  maintenance: { on: false, text: "" }, modes: {}, levels: { closed: [], force_open: [], text: "" }, story: { closed: [], text: "" },
  prices: {}, off_items: [], price_pct: 100, banner: { on: false, title: "", text: "", style: "news" }, events: [], board: { visible: true },
  credits: { mult: 1, ops: [] }, broadcast: { id: 0, text: "" }, rewards: { base: 2, good: 3, good_score: 4000, min_score: 300 }, limits: { play_min: 60, break_min: 10 },
};
const inRanges = (n, r) => (r || []).some((x) => Array.isArray(x) && x.length === 2 && x[0] <= n && n <= x[1]);

class Cloud {
  constructor() {
    this.cfg = structuredClone(DEFAULT); this.v = 0; this.online = false; this.admin = false; this.kick = null; this.pending = []; this.first = true; this.opsGet = null; this.opsSet = null;
    this.skew = 0; this.cid = rand(8); this.modeFn = () => "menu"; this.done = ""; this.boards = {}; this.timer = 0; this.error = "";
    this.auth = store.get();
  }
  get base() { return BASE; }
  get user() { const c = this.auth && claimsOf(this.auth.id_token); return c ? { id: c.sub, name: c.name || c.nickname || "PILOT", email: c.email || "", picture: c.picture || "" } : null; }

  // ---------------------------------------------------------------- sign in (Authorization Code + PKCE, no secret in the page)
  async login() {
    const verifier = rand(48), state = rand(16), challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    sessionStorage.setItem("sf_pkce", JSON.stringify({ verifier, state }));
    const q = new URLSearchParams({ response_type: "code", client_id: AUTH0_CLIENT_ID, redirect_uri: REDIRECT(), scope: "openid profile email offline_access", code_challenge: challenge, code_challenge_method: "S256", state, connection: "google-oauth2", prompt: "select_account" });
    location.assign(`https://${AUTH0_DOMAIN}/authorize?${q}`);
  }
  /** Call once at start-up: finishes a sign-in when the page was opened by the redirect back from Google. */
  async finishLogin() {
    const u = new URL(location.href), code = u.searchParams.get("code"), state = u.searchParams.get("state"), err = u.searchParams.get("error_description");
    if (!code && !err) return;
    history.replaceState(null, "", REDIRECT());
    if (err) { this.error = err; return; }
    let p = null; try { p = JSON.parse(sessionStorage.getItem("sf_pkce") || "null"); } catch (_) {}
    sessionStorage.removeItem("sf_pkce"); if (!p || p.state !== state) { this.error = "Sign-in was not completed. Please try again."; return; }
    try {
      const r = await fetch(`https://${AUTH0_DOMAIN}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grant_type: "authorization_code", client_id: AUTH0_CLIENT_ID, code, code_verifier: p.verifier, redirect_uri: REDIRECT() }) });
      const d = await r.json(); if (!d.id_token) throw new Error(d.error_description || d.error || "no token");
      this.auth = { id_token: d.id_token, refresh_token: d.refresh_token || (this.auth && this.auth.refresh_token) || "" }; store.set(this.auth);
    } catch (e) { this.error = "Sign-in failed: " + e.message; }
  }
  async logout() {
    try { await Promise.race([this.post("/api/logout"), new Promise((r) => setTimeout(r, 3000))]); } catch (_) {}      // closes the dashboard too
    this.auth = null; this.admin = false; store.set(null); clearTimeout(this.pushT);
    location.assign(`https://${AUTH0_DOMAIN}/v2/logout?` + new URLSearchParams({ client_id: AUTH0_CLIENT_ID, returnTo: REDIRECT() }));
  }
  /** A current login token, refreshed when it is about to expire ('' when signed out). */
  async token() {
    const a = this.auth; if (!a) return "";
    const c = claimsOf(a.id_token); if (c && c.exp * 1000 > Date.now() + 120000) return a.id_token;
    if (!a.refresh_token) { this.auth = null; store.set(null); return ""; }
    try {
      const r = await fetch(`https://${AUTH0_DOMAIN}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grant_type: "refresh_token", client_id: AUTH0_CLIENT_ID, refresh_token: a.refresh_token }) });
      const d = await r.json(); if (!d.id_token) throw 0;
      this.auth = { id_token: d.id_token, refresh_token: d.refresh_token || a.refresh_token }; store.set(this.auth); return d.id_token;
    } catch (_) { return ""; }
  }

  // ---------------------------------------------------------------- the game server
  async get(path, timeout = 9000) {
    const tok = await this.token(), ac = new AbortController(), t = setTimeout(() => ac.abort(), timeout);
    try { const r = await fetch(BASE + path, { headers: tok ? { Authorization: "Bearer " + tok } : {}, signal: ac.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); }
  }
  async req(method, path, body) {
    const tok = await this.token(); const r = await fetch(BASE + path, { method, headers: { "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body || {}), keepalive: true });
    return r.json();
  }
  async post(path, body) {
    const tok = await this.token(); const r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body || {}) });
    if (!r.ok) throw new Error(r.status); return r.json();
  }
  start(modeFn) {
    this.modeFn = modeFn || this.modeFn; clearInterval(this.timer); this.poll(); this.timer = setInterval(() => this.poll(), 8000);
    this.me();
  }
  async me() { try { const d = await this.get("/api/me"); this.admin = !!(d && d.admin); } catch (_) { this.admin = false; } }
  async poll() {
    try {
      const done = this.done; this.done = "";
      const d = await this.get(`/api/state?v=${this.v}&wait=0&c=${this.cid}&m=${encodeURIComponent(this.modeFn() || "menu")}&d=${done}`);
      if (typeof d.now === "number") this.skew = d.now * 1000 - Date.now();
      this.online = true; this.kick = d.kick && typeof d.kick === "object" ? String(d.kick.text || "Removed from the game") : null;
      if (d.same || !d.cfg) return;
      const cfg = { ...structuredClone(DEFAULT), ...d.cfg }, old = this.cfg;
      if (!this.first && cfg.broadcast.id > old.broadcast.id && cfg.broadcast.text) this.pending.push({ say: cfg.broadcast.text });
      // Credit orders reach each player once: the game remembers the last order number it handled, in the player's own save.
      // A brand-new save starts at the newest order, so joining later (or opening the game again) never pays out twice.
      const ops = (cfg.credits.ops || []).filter((o) => o && Number.isInteger(o.id)).sort((a, b) => a.id - b.id), top = ops.length ? ops[ops.length - 1].id : 0, seen = this.opsGet ? this.opsGet() : null;
      if (this.opsSet && (seen == null || top > seen)) { if (seen != null) for (const op of ops) if (op.id > seen) this.pending.push({ op }); this.opsSet(top); }
      this.cfg = cfg; this.v = d.v | 0; this.first = false;
    } catch (_) { this.online = false; }
  }
  drain() { const o = this.pending; this.pending = []; return o; }

  /** The time according to the game server (so changing the phone's clock does not open Sunday early). */
  now() { return Date.now() + this.skew; }
  /** Story and Levels are open on Sundays only. */
  sunday() { return new Date(this.now()).getDay() === 0; }
  /** Events that are switched on and running now. */
  events() { const n = this.now() / 1000; return (this.cfg.events || []).filter((e) => e && e.on && (!e.start || e.start <= n) && (!e.end || n <= e.end)); }

  // ---------------------------------------------------------------- what the game asks (an admin always gets through)
  maintenance() { const m = this.cfg.maintenance; return !this.admin && !!m.on ? String(m.text || "The game is being updated. Please come back soon.") : null; }
  modeClosed(mode) { const m = (this.cfg.modes || {})[mode]; return !this.admin && m && m.open === false ? String(m.text || "Closed for now") : null; }
  levelClosed(n) { return !this.admin && inRanges(n, this.cfg.levels.closed); }
  levelForced(n) { return inRanges(n, this.cfg.levels.force_open); }
  levelText() { return String(this.cfg.levels.text || "Under maintenance"); }
  storyClosed(n) { return !this.admin && inRanges(n, this.cfg.story.closed); }
  storyText() { return String(this.cfg.story.text || "Under maintenance"); }
  price(it) { const p = this.cfg.prices[it.id]; if (Number.isInteger(p)) return p; const pct = this.cfg.price_pct; return pct !== 100 && it.price ? Math.max(1, Math.round(it.price * pct / 100)) : it.price; }
  itemOff(it) { return (this.cfg.off_items || []).includes(it.id); }
  banner() { const b = this.cfg.banner; return b.on && (b.title || b.text) ? b : null; }
  boardVisible() { return this.cfg.board.visible !== false; }
  get rewards() { return this.cfg.rewards; }
  get creditMult() { return Number(this.cfg.credits.mult) || 1; }

  // ---------------------------------------------------------------- leaderboard
  async submit(board, score) { if (!(score > 0) || !this.auth) return; try { await this.post("/api/score", { board, score: Math.floor(score) }); } catch (_) {} }
  async loadBoard(board) { this.boards[board] = null; try { this.boards[board] = await this.get(`/api/board?name=${encodeURIComponent(board)}&limit=50`); } catch (_) { this.boards[board] = { error: true }; } }
  /** The dashboard page of the server, opened in a new tab with the current sign-in (admins only). */
  async openDashboard() { const t = await this.token(); if (t) window.open(`${BASE}/panel#t=${encodeURIComponent(t)}`, "_blank", "noopener"); }
}

export const cloud = new Cloud();

/** Watches the site for a newer build. The menu reloads by itself a moment after one appears (never in the middle of a flight). */
export const updater = {
  known: null, ready: false,
  async check() {
    try { const r = await fetch("version.json?_=" + Date.now(), { cache: "no-store" }); if (!r.ok) return; const v = (await r.json()).v; if (this.known === null) this.known = v; else if (v !== this.known) this.ready = true; } catch (_) {}
  },
  start() { this.check(); setInterval(() => this.check(), 45000); document.addEventListener("visibilitychange", () => { if (!document.hidden) this.check(); }); },
};

// ------------------------------------------------------------------ progress follows the account
const pristine = (d) => !d.credits && !d.cleared && !d.best && !(d.owned || []).length && !d.story && !d.coopBest;
const mergeVal = (x, y) => {
  if (y === undefined) return x; if (x === undefined) return structuredClone(y);
  if (typeof x === "number" && typeof y === "number") return Math.max(x, y);
  if (Array.isArray(x) && Array.isArray(y)) return [...new Set([...x, ...y])];
  if (x && y && typeof x === "object" && typeof y === "object" && !Array.isArray(x)) { const o = { ...x }; for (const k of Object.keys(y)) o[k] = mergeVal(x[k], y[k]); return o; }
  return x;
};
const strip = (d) => { const o = structuredClone(d); delete o.cloudRev; delete o.cloudEpoch; delete o.unsynced; return o; };

export const progress = {
  app: null, busy: false,
  /** Called once the save is loaded. Pulls the account's progress and combines it with this device's. */
  async attach(app) {
    this.app = app; if (!cloud.auth || this.busy) return; this.busy = true;
    try {
      const r = await cloud.get("/api/profile"), sv = app.save, local = sv.d, before = JSON.stringify(local);
      if (r.data) {
        const reset = local.cloudEpoch !== undefined && r.epoch > local.cloudEpoch, same = local.cloudRev === r.rev && local.cloudEpoch === r.epoch;
        if (reset || pristine(local) || (!local.unsynced && !same)) sv.d = { ...sv.d, ...strip(r.data), settings: { ...sv.d.settings, ...(r.data.settings || {}) } };   // nothing here to lose: take the account's copy
        else if (!same) { const m = mergeVal(strip(local), strip(r.data)); m.credits = Math.max(local.credits || 0, r.data.credits || 0); m.settings = local.settings; sv.d = m; }
      } else if (pristine(local)) {
        try { const g = JSON.parse(localStorage.getItem("sf_save_guest") || "null"); if (g && !pristine(g)) sv.d = { ...sv.d, ...g, settings: { ...sv.d.settings, ...(g.settings || {}) } }; } catch (_) {}   // first sign-in: bring this device's guest progress along
      }
      sv.d.cloudEpoch = r.epoch; sv.d.cloudRev = r.rev;
      if (JSON.stringify(sv.d) !== before) { sv.d.unsynced = true; sv.persist(); app.refreshProfile && app.refreshProfile(); }
      await this.push();
    } catch (_) {} finally { this.busy = false; }
  },
  /** The save changed: send it to the account a few seconds later (one request for a burst of changes). */
  dirty() { if (!cloud.auth || !this.app) return; clearTimeout(cloud.pushT); cloud.pushT = setTimeout(() => this.push(), 6000); },
  async push() {
    const sv = this.app && this.app.save; if (!sv || !cloud.auth || !sv.d.unsynced) return;
    try {
      const r = await cloud.req("PUT", "/api/profile", { epoch: sv.d.cloudEpoch || 0, data: strip(sv.d) });
      if (r.ok) { sv.d.cloudEpoch = r.epoch; sv.d.cloudRev = r.rev; sv.d.unsynced = false; sv.persist(); }
      else if (r.stale) { sv.d.cloudEpoch = undefined; sv.d.unsynced = false; await this.attach(this.app); }
    } catch (_) {}
  },
  start(app) { this.attach(app); document.addEventListener("visibilitychange", () => { if (document.hidden) this.push(); else this.attach(app); }); addEventListener("pagehide", () => this.push()); },
};
