import { Aedes } from "aedes"; import { WebSocketServer, createWebSocketStream } from "ws"; import http from "http";
const aedes = await Aedes.createBroker?.() ?? new Aedes();
const srv = http.createServer(); const wss = new WebSocketServer({ server: srv, handleProtocols: (p) => [...p][0] });
wss.on("connection", (ws) => aedes.handle(createWebSocketStream(ws)));
srv.listen(18830, "127.0.0.1", () => console.log("broker up"));
