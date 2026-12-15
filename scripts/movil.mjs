#!/usr/bin/env node
/**
 * Play from the phone: a small gate on the home network in front of the Grimoire server.
 *
 * The Grimoire server itself only listens on this computer (127.0.0.1). This gate listens on the
 * home network and lets a device through once it has typed the PIN; the device then keeps a cookie.
 * Without the PIN nobody on the Wi-Fi can read your games, your settings or your API keys.
 *
 *   npm run movil            starts the gate, and the Grimoire server too if it is not running
 *   node scripts/movil.mjs --gate-only   only the gate (what the app's "Jugar en el móvil" button runs)
 *
 * Settings: GRIMOIRE_PORT (server, default 3123) and GRIMOIRE_MOBILE_PORT (gate, default 3124).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const DATA_DIR = path.join(ROOT, "data");
const ACCESS_FILE = path.join(DATA_DIR, "mobile-access.json");
const TARGET_PORT = Number(process.env.GRIMOIRE_PORT || 3123);
const GATE_PORT = Number(process.env.GRIMOIRE_MOBILE_PORT || 3124);
const COOKIE = "grimoire_access";
const GATE_ONLY = process.argv.includes("--gate-only");

// ── Access: a PIN to type once per device, and the token its cookie keeps ─────────────────────
function loadAccess() {
  try {
    const saved = JSON.parse(fs.readFileSync(ACCESS_FILE, "utf8"));
    if (/^\d{6}$/.test(saved.pin) && /^[a-f0-9]{64}$/.test(saved.token)) return saved;
  } catch {
    // first run
  }
  return { pin: String(crypto.randomInt(0, 1_000_000)).padStart(6, "0"), token: crypto.randomBytes(32).toString("hex") };
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) out.push(a.address);
    }
  }
  // Home routers usually hand out 192.168.x.x: put those first.
  return out.sort((a, b) => Number(b.startsWith("192.168.")) - Number(a.startsWith("192.168.")));
}

const access = loadAccess();
const urls = lanAddresses().map((ip) => `http://${ip}:${GATE_PORT}`);

function saveAccess() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(
    ACCESS_FILE,
    JSON.stringify({ ...access, pid: process.pid, port: GATE_PORT, urls, startedAt: new Date().toISOString() }, null, 2)
  );
}

function clearRunningState() {
  try {
    const saved = JSON.parse(fs.readFileSync(ACCESS_FILE, "utf8"));
    if (saved.pid === process.pid) {
      delete saved.pid;
      fs.writeFileSync(ACCESS_FILE, JSON.stringify(saved, null, 2));
    }
  } catch {
    // nothing to clear
  }
}

function hasAccess(req) {
  const cookie = req.headers.cookie || "";
  const value = cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  if (!value || value.length !== access.token.length) return false;
  return crypto.timingSafeEqual(Buffer.from(value), Buffer.from(access.token));
}

// Five wrong PINs from one address lock it out for ten minutes.
const failures = new Map();
function lockedOut(ip) {
  const f = failures.get(ip);
  if (!f) return false;
  if (Date.now() - f.since > 10 * 60_000) {
    failures.delete(ip);
    return false;
  }
  return f.count >= 5;
}
function recordFailure(ip) {
  const f = failures.get(ip);
  if (!f || Date.now() - f.since > 10 * 60_000) failures.set(ip, { count: 1, since: Date.now() });
  else f.count++;
}

// ── The PIN page ──────────────────────────────────────────────────────────────────────────────
function pinPage(message = "") {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0b0c0e"><title>Grimoire · Acceso</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100dvh; display:grid; place-items:center; background:radial-gradient(circle at 50% 20%,#1b1813,#0b0c0e 70%); color:#e7e0d2; font:16px/1.5 Georgia, "Times New Roman", serif; }
  main { width:min(340px, 88vw); text-align:center; }
  h1 { font-weight:500; font-size:40px; letter-spacing:.02em; margin:0 0 4px; color:#ead3a6; }
  p { color:#8f877a; font-size:14px; margin:0 0 28px; font-family: system-ui, sans-serif; }
  input { width:100%; box-sizing:border-box; padding:14px; font:600 28px/1 ui-monospace, Consolas, monospace; letter-spacing:.4em; text-align:center; color:#f1e6cf; background:#121316; border:1px solid #3a3326; border-radius:4px; outline:none; }
  input:focus { border-color:#8a6f45; }
  button { margin-top:14px; width:100%; padding:13px; font:600 15px system-ui, sans-serif; color:#1a140b; background:linear-gradient(180deg,#d9b779,#a8834d); border:0; border-radius:4px; }
  .err { color:#e79a8f; margin:14px 0 0; font-size:13.5px; }
</style></head>
<body><main>
  <h1>Grimoire</h1>
  <p>Escribe el PIN que aparece en tu ordenador, en «Jugar en el móvil».</p>
  <form method="post" action="/__acceso">
    <input name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" autofocus required aria-label="PIN">
    <button type="submit">Entrar</button>
  </form>
  ${message ? `<p class="err">${message}</p>` : ""}
</main></body></html>`;
}

function readBody(req, limit = 2048) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > limit) {
        reject(new Error("too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

// ── Forwarding to the Grimoire server ────────────────────────────────────────────────────────
function forwardHeaders(req) {
  const headers = { ...req.headers };
  const publicOrigin = `http://${req.headers.host}`;
  headers.host = `localhost:${TARGET_PORT}`;
  for (const key of ["origin", "referer"]) {
    if (typeof headers[key] === "string" && headers[key].startsWith(publicOrigin)) {
      headers[key] = `http://localhost:${TARGET_PORT}${headers[key].slice(publicOrigin.length)}`;
    }
  }
  // Tells the app the request came through the gate (it never shows the PIN to these).
  delete headers["x-grimoire-gate"];
  headers["x-grimoire-gate"] = "1";
  return headers;
}

function proxy(req, res) {
  const upstream = http.request(
    { host: "127.0.0.1", port: TARGET_PORT, method: req.method, path: req.url, headers: forwardHeaders(req) },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    }
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Grimoire no está en marcha en el ordenador.");
  });
  req.pipe(upstream);
}

const server = http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress || "";

  if (req.url === "/__acceso" && req.method === "POST") {
    if (lockedOut(ip)) {
      res.writeHead(429, { "Content-Type": "text/html; charset=utf-8" });
      res.end(pinPage("Demasiados intentos. Espera unos minutos."));
      return;
    }
    let pin = "";
    try {
      pin = new URLSearchParams(await readBody(req)).get("pin")?.trim() || "";
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (pin.length === 6 && crypto.timingSafeEqual(Buffer.from(pin), Buffer.from(access.pin))) {
      failures.delete(ip);
      res.writeHead(303, {
        Location: "/",
        "Set-Cookie": `${COOKIE}=${access.token}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax`,
      });
      res.end();
      return;
    }
    recordFailure(ip);
    res.writeHead(401, { "Content-Type": "text/html; charset=utf-8" });
    res.end(pinPage("PIN incorrecto."));
    return;
  }

  if (!hasAccess(req)) {
    const wantsPage = req.method === "GET" && (req.headers.accept || "").includes("text/html");
    res.writeHead(401, { "Content-Type": wantsPage ? "text/html; charset=utf-8" : "application/json" });
    res.end(wantsPage ? pinPage() : JSON.stringify({ error: "Falta el PIN de acceso." }));
    return;
  }

  proxy(req, res);
});

// Live reload and other websockets
server.on("upgrade", (req, socket, head) => {
  if (!hasAccess(req)) {
    socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
    return;
  }
  const upstream = net.connect(TARGET_PORT, "127.0.0.1", () => {
    const headers = forwardHeaders(req);
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (const [k, v] of Object.entries(headers)) {
      for (const value of Array.isArray(v) ? v : [v]) if (value !== undefined) lines.push(`${k}: ${value}`);
    }
    upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

// ── Start ─────────────────────────────────────────────────────────────────────────────────────
function serverIsUp() {
  return new Promise((resolve) => {
    const s = net.connect(TARGET_PORT, "127.0.0.1", () => {
      s.end();
      resolve(true);
    });
    s.on("error", () => resolve(false));
  });
}

let child = null;
if (!GATE_ONLY && !(await serverIsUp())) {
  console.log(`Arrancando Grimoire en http://localhost:${TARGET_PORT} …`);
  child = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["next", "dev", "-H", "127.0.0.1", "-p", String(TARGET_PORT)], {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
}

server.listen(GATE_PORT, "0.0.0.0", () => {
  saveAccess();
  console.log("\n  Grimoire en el móvil");
  console.log("  Conecta el móvil a la misma red wifi y abre:");
  for (const u of urls) console.log(`    ${u}`);
  console.log(`  PIN: ${access.pin}\n`);
});
server.on("error", (err) => {
  console.error(err.code === "EADDRINUSE" ? `El puerto ${GATE_PORT} ya está en uso: ¿ya está abierto el acceso móvil?` : err);
  process.exit(1);
});

function shutdown() {
  clearRunningState();
  child?.kill();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("exit", clearRunningState);
