/*
 * Navigator bridge
 * ----------------
 * A browser page cannot send or receive UDP. This small program (Node.js 16 or newer, no packages needed)
 * runs on the kiosk computer and does it for the page:
 *
 *   page  --HTTP POST /send-->  bridge  --OSC over UDP-->  TAIT Navigator
 *   page  <--/events stream---  bridge  <--OSC over UDP--  TAIT Navigator   (replies such as "code is valid")
 *
 * It also serves index.html from this folder, so the kiosk can simply open http://localhost:8787
 *
 * Edit the CONFIG block below (or set the environment variables shown) to match your Navigator setup.
 */
const dgram = require("dgram");
const http = require("http");
const fs = require("fs");
const path = require("path");

const CONFIG = {
  navigatorHost: process.env.NAV_HOST || "192.168.1.50",   // IP address of the Navigator computer (PLACEHOLDER, change me)
  navigatorPort: Number(process.env.NAV_PORT || 8000),     // UDP port Navigator listens on          (PLACEHOLDER, change me)
  listenPort:    Number(process.env.LISTEN_PORT || 9000),  // UDP port this program listens on for Navigator's replies
  httpPort:      Number(process.env.HTTP_PORT || 8787),    // port the page talks to on this computer
  // Websites allowed to use this bridge. Anything else is refused, so a random website can never fire cues.
  allowedOrigins: [
    "http://localhost:8787", "http://127.0.0.1:8787",
    "https://onedrkflame.github.io",
  ],
  // The page may only send OSC addresses that start with this.
  allowedPrefix: "/kiosk/",
};

/* ---------- OSC encode / decode (strings, int32, float32, true/false) ---------- */
const pad4 = n => (4 - (n % 4)) % 4;
function oscString(s) { const b = Buffer.from(String(s) + "\0", "utf8"); return Buffer.concat([b, Buffer.alloc(pad4(b.length))]); }

function oscEncode(address, args) {
  let tags = ",", parts = [];
  for (const a of args) {
    if (typeof a === "boolean") tags += a ? "T" : "F";
    else if (typeof a === "number" && Number.isInteger(a)) { tags += "i"; const b = Buffer.alloc(4); b.writeInt32BE(a); parts.push(b); }
    else if (typeof a === "number") { tags += "f"; const b = Buffer.alloc(4); b.writeFloatBE(a); parts.push(b); }
    else { tags += "s"; parts.push(oscString(a)); }
  }
  return Buffer.concat([oscString(address), oscString(tags), ...parts]);
}

function readString(buf, pos) {
  let end = buf.indexOf(0, pos); if (end < 0) end = buf.length;
  const s = buf.toString("utf8", pos, end);
  return [s, pos + (end - pos) + 1 + pad4(end - pos + 1)];
}

function oscDecode(buf) {
  if (buf.length && buf[0] === 0x2f /* "/" */) {
    let [address, pos] = readString(buf, 0);
    let tags = ",";
    if (pos < buf.length) [tags, pos] = readString(buf, pos);
    const args = [];
    for (const t of tags.slice(1)) {
      if (t === "i") { args.push(buf.readInt32BE(pos)); pos += 4; }
      else if (t === "f") { args.push(buf.readFloatBE(pos)); pos += 4; }
      else if (t === "s") { let s; [s, pos] = readString(buf, pos); args.push(s); }
      else if (t === "T") args.push(true);
      else if (t === "F") args.push(false);
      else if (t === "h") { args.push(Number(buf.readBigInt64BE(pos))); pos += 8; }
      else if (t === "d") { args.push(buf.readDoubleBE(pos)); pos += 8; }
      else break;   // unsupported type: stop reading arguments
    }
    return { address, args };
  }
  // Not OSC: treat it as a plain text UDP message, for example "VALID 2 600"
  return { address: "/text", args: [buf.toString("utf8").trim()] };
}

/* ---------- UDP ---------- */
const out = dgram.createSocket("udp4");
const inn = dgram.createSocket("udp4");
const clients = new Set();   // open /events streams

inn.on("message", (msg, rinfo) => {
  let m;
  try { m = oscDecode(msg); } catch (e) { console.log("Could not read a UDP message from", rinfo.address, e.message); return; }
  console.log("<- Navigator", m.address, JSON.stringify(m.args));
  const line = "data: " + JSON.stringify(m) + "\n\n";
  clients.forEach(res => res.write(line));
});
inn.on("error", e => {
  console.error(e.code === "EADDRINUSE"
    ? `Port ${CONFIG.listenPort} is already in use. Close the other program or change LISTEN_PORT.`
    : "UDP listen error: " + e.message);
  process.exit(1);
});
inn.bind(CONFIG.listenPort, () => console.log(`Listening for Navigator replies on UDP ${CONFIG.listenPort}`));

function sendToNavigator(address, args) {
  const buf = oscEncode(address, args);
  out.send(buf, CONFIG.navigatorPort, CONFIG.navigatorHost, err => {
    if (err) console.error("Send failed:", err.message);
  });
  console.log("-> Navigator", address, JSON.stringify(args));
}

/* ---------- HTTP for the page ---------- */
const originOk = o => !o || CONFIG.allowedOrigins.includes(o);   // no Origin header = same origin or a local tool

function cors(req, res) {
  const o = req.headers.origin;
  if (o && CONFIG.allowedOrigins.includes(o)) res.setHeader("Access-Control-Allow-Origin", o);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Private-Network", "true");   // lets an online page talk to this computer
}

const server = http.createServer((req, res) => {
  cors(req, res);
  const url = req.url.split("?")[0];
  if (req.method === "OPTIONS") { res.writeHead(originOk(req.headers.origin) ? 204 : 403); return res.end(); }
  if (!originOk(req.headers.origin)) { res.writeHead(403); return res.end("Origin not allowed"); }

  if (req.method === "GET" && url === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(": connected\n\n");
    clients.add(res);
    const ping = setInterval(() => res.write(": ping\n\n"), 15000);
    req.on("close", () => { clearInterval(ping); clients.delete(res); });
    return;
  }

  if (req.method === "GET" && url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, navigator: `${CONFIG.navigatorHost}:${CONFIG.navigatorPort}`, listen: CONFIG.listenPort }));
  }

  if (req.method === "POST" && url === "/send") {
    let body = "";
    req.on("data", c => { body += c; if (body.length > 10000) req.destroy(); });
    req.on("end", () => {
      try {
        const { address, args = [] } = JSON.parse(body);
        if (typeof address !== "string" || !address.startsWith(CONFIG.allowedPrefix) || !Array.isArray(args) || args.length > 16) throw new Error("not allowed");
        sendToNavigator(address, args);
        res.writeHead(200, { "Content-Type": "application/json" }); res.end('{"ok":true}');
      } catch (e) { res.writeHead(400); res.end("Bad message: " + e.message); }
    });
    return;
  }

  if (req.method === "GET" && (url === "/" || url === "/index.html")) {
    const tryRead = (list) => fs.readFile(list[0], (err, data) => {
      if (err && list.length > 1) return tryRead(list.slice(1));
      if (err) { res.writeHead(404); return res.end("index.html was not found next to navigator-bridge.js"); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" }); res.end(data);
    });
    tryRead([path.join(__dirname, "index.html"), path.join(__dirname, "..", "index.html")]);
    return;
  }

  res.writeHead(404); res.end("Not found");
});

server.on("error", e => {
  console.error(e.code === "EADDRINUSE" ? `Port ${CONFIG.httpPort} is already in use. Is the bridge already running?` : e.message);
  process.exit(1);
});
server.listen(CONFIG.httpPort, "127.0.0.1", () => {
  console.log(`Bridge ready. Open http://localhost:${CONFIG.httpPort} on this computer.`);
  console.log(`Sending OSC to ${CONFIG.navigatorHost}:${CONFIG.navigatorPort}`);
});
