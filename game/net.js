// Online play without a server of our own: two copies of the game meet through a free public MQTT relay (MQTT 3.1.1 over a secure
// WebSocket, written here from scratch) by agreeing on a short room code. Nothing is installed and no account is needed.
// Players only ever see the friendly relay names; addresses are never shown.
export const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", CODE_LEN = 6;
import { cloud } from "./cloud.js";
// The game's own server comes first (it is near the players it serves and is not shared with the whole internet); the public brokers are the fallback.
export const BROKERS = [["Star Fury Server", cloud.base.replace(/^http/, "ws") + "/"], ["EMQX Public Broker", "wss://broker.emqx.io:8084/mqtt"], ["HiveMQ Public Broker", "wss://broker.hivemq.com:8884/mqtt"]];
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(CODE_LEN)), (b) => ALPHABET[b % ALPHABET.length]).join("");
export const cleanCode = (s) => (s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/[01IO]/g, "").slice(0, CODE_LEN);
const enc = new TextEncoder(), dec = new TextDecoder();

// ---- MQTT 3.1.1 packets (QoS 0 only)
const varLen = (n) => { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; o.push(b); } while (n > 0); return o; };
const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
const pack = (head, body) => { const o = new Uint8Array(1 + varLen(body.length).length + body.length); o[0] = head; const l = varLen(body.length); o.set(l, 1); o.set(body, 1 + l.length); return o; };
export const mqtt = {
  connect: (id, keep = 30) => pack(0x10, [...str("MQTT"), 4, 2, keep >> 8, keep & 255, ...str(id)]),
  subscribe: (pid, topic) => pack(0x82, [pid >> 8, pid & 255, ...str(topic), 0]),
  publish: (topic, payload) => { const t = str(topic), p = typeof payload === "string" ? enc.encode(payload) : payload, b = new Uint8Array(t.length + p.length); b.set(t); b.set(p, t.length); return pack(0x30, b); },
  ping: () => new Uint8Array([0xC0, 0]), disconnect: () => new Uint8Array([0xE0, 0]),
};
/** Split a byte stream into packets. Returns [{type, flags, body}], keeping any incomplete tail in `st.buf`. */
export function parse(st, chunk) {
  const a = new Uint8Array(st.buf.length + chunk.length); a.set(st.buf); a.set(chunk, st.buf.length); const out = []; let i = 0;
  while (a.length - i >= 2) {
    let n = 0, mul = 1, j = i + 1, b;
    do { if (j >= a.length) { b = null; break; } b = a[j++]; n += (b & 127) * mul; mul *= 128; } while (b & 128);
    if (b === null || a.length - j < n) break;
    out.push({ type: a[i] >> 4, flags: a[i] & 15, body: a.subarray(j, j + n) }); i = j + n;
  }
  st.buf = a.slice(i); return out;
}
export function readPublish(body) { const tl = (body[0] << 8) | body[1]; return { topic: dec.decode(body.subarray(2, 2 + tl)), payload: body.subarray(2 + tl) }; }

/** One end of a room. role "h" (host) or "g" (guest). Calls onmsg(obj) for messages from the other side. */
export class Link {
  constructor(room, role, brokers = globalThis.SF_BROKERS || BROKERS) {
    this.room = room; this.role = role; this.brokers = brokers; this.state = "connecting"; this.via = ""; this.tx = 0; this.rx = 0; this.failovers = 0;
    this.onmsg = () => {}; this.onstate = () => {}; this.closed = false; this.pending = []; this.try(0);
  }
  get inTopic() { return `sf1/w/${this.room}/${this.role === "h" ? "g2h" : "h2g"}`; }
  get outTopic() { return `sf1/w/${this.room}/${this.role === "h" ? "h2g" : "g2h"}`; }
  try(i) {
    if (this.closed) return; if (i >= this.brokers.length) { this.state = "failed"; this.onstate(this.state); return; }
    this.at = i; const [name, url] = this.brokers[i]; let ws, ok = false, st = { buf: new Uint8Array(0) };
    const fail = () => { if (this.closed || ok === "dead") return; const was = ok; ok = "dead"; clearInterval(this.ping); if (was === true) { this.state = "lost"; this.onstate(this.state); } else { this.failovers++; this.try(i + 1); } };
    try { ws = new WebSocket(url, "mqtt"); } catch (_) { fail(); return; }
    ws.binaryType = "arraybuffer"; this.ws = ws; const timer = setTimeout(() => { if (ok !== true) { try { ws.close(); } catch (_) {} fail(); } }, 6000);
    ws.onopen = () => ws.send(mqtt.connect("sf" + Math.random().toString(36).slice(2, 10)));
    ws.onerror = ws.onclose = () => { clearTimeout(timer); fail(); };
    ws.onmessage = (e) => {
      for (const p of parse(st, new Uint8Array(e.data))) {
        if (p.type === 2) { if (p.body[1] !== 0) { try { ws.close(); } catch (_) {} fail(); return; } ws.send(mqtt.subscribe(1, this.inTopic)); }
        else if (p.type === 9) { if (p.body[p.body.length - 1] === 0x80) { try { ws.close(); } catch (_) {} fail(); return; } ok = true; clearTimeout(timer); this.via = name; this.state = "ready"; this.ping = setInterval(() => { try { ws.send(mqtt.ping()); } catch (_) {} }, 20000); this.onstate(this.state); for (const m of this.pending.splice(0)) this.send(m); }
        else if (p.type === 3) { const { payload } = readPublish(p.body); this.rx += payload.length; try { this.onmsg(JSON.parse(dec.decode(payload))); } catch (_) {} }
      }
    };
  }
  /** Nobody answered on this relay: drop it and try the next one (the host may be on another). */
  cycle() { if (this.closed) return; clearInterval(this.ping); try { this.ws.onclose = this.ws.onerror = null; this.ws.close(); } catch (_) {} this.at = ((this.at ?? 0) + 1) % this.brokers.length; this.state = "connecting"; this.try(this.at); }
  send(obj) {
    if (this.state !== "ready") { if (this.state === "connecting") this.pending.push(obj); return; }
    const s = JSON.stringify(obj); this.tx += s.length; try { this.ws.send(mqtt.publish(this.outTopic, s)); } catch (_) {}
  }
  close() { this.closed = true; clearInterval(this.ping); try { this.ws?.send(mqtt.disconnect()); this.ws?.close(); } catch (_) {} this.state = "closed"; }
}
