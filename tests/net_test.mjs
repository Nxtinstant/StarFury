import { mqtt, parse, readPublish, newCode, cleanCode } from "../web/game/net.js";
const big = "x".repeat(300), pk = mqtt.publish("a/b", JSON.stringify({ big }));
const st = { buf: new Uint8Array(0) }; let out = [];
for (let i = 0; i < pk.length; i += 7) out.push(...parse(st, pk.subarray(i, i + 7)));          // byte-by-byte-ish: reassembly
const two = new Uint8Array([...pk, ...mqtt.ping()]); out.push(...parse(st, two));
if (out.length !== 3 || out[0].type !== 3 || out[2].type !== 12) throw new Error("parse " + out.length);
const r = readPublish(out[0].body); if (r.topic !== "a/b" || JSON.parse(new TextDecoder().decode(r.payload)).big !== big) throw new Error("publish");
const c = newCode(); if (!/^[A-HJ-NP-Z2-9]{6}$/.test(c) || cleanCode(" " + c.toLowerCase() + "-") !== c) throw new Error("code " + c);
console.log("net: OK");
