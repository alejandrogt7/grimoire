import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { NextRequest, NextResponse } from "next/server";

/**
 * "Jugar en el móvil": opens and closes the PIN gate (scripts/movil.mjs) that lets devices on the
 * home network reach this computer's Grimoire. Only this computer may see the PIN or open the gate.
 */

const ROOT = process.cwd();
const ACCESS_FILE = path.join(ROOT, "data", "mobile-access.json");
const SCRIPT = path.join(ROOT, "scripts", "movil.mjs");

interface AccessState {
  pin?: string;
  pid?: number;
  port?: number;
  urls?: string[];
}

function readState(): AccessState {
  try {
    return JSON.parse(fs.readFileSync(ACCESS_FILE, "utf8")) as AccessState;
  } catch {
    return {};
  }
}

function alive(pid?: number): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** A request typed on this computer, not one forwarded by the gate from the network. */
function fromThisComputer(req: NextRequest): boolean {
  if (req.headers.get("x-grimoire-gate")) return false;
  const host = (req.headers.get("host") || "").toLowerCase();
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}

function describe(req: NextRequest) {
  const state = readState();
  const running = alive(state.pid);
  if (!fromThisComputer(req)) return { running, viaGate: true };
  return { running, urls: running ? state.urls || [] : [], pin: running ? state.pin : undefined, port: state.port };
}

export async function GET(req: NextRequest) {
  return NextResponse.json(describe(req));
}

export async function POST(req: NextRequest) {
  if (!fromThisComputer(req)) return NextResponse.json({ error: "Solo desde el ordenador." }, { status: 403 });
  if (!alive(readState().pid)) {
    const child = spawn(process.execPath, [SCRIPT, "--gate-only"], {
      cwd: ROOT,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, GRIMOIRE_PORT: process.env.PORT || req.nextUrl.port || "3123" },
    });
    child.unref();
    // The gate writes its PIN and addresses once it listens.
    for (let i = 0; i < 25 && !alive(readState().pid); i++) await new Promise((r) => setTimeout(r, 200));
    if (!alive(readState().pid)) {
      return NextResponse.json({ error: "No se ha podido abrir el acceso (¿el puerto 3124 está ocupado?)." }, { status: 500 });
    }
  }
  return NextResponse.json(describe(req));
}

export async function DELETE(req: NextRequest) {
  if (!fromThisComputer(req)) return NextResponse.json({ error: "Solo desde el ordenador." }, { status: 403 });
  const state = readState();
  if (alive(state.pid)) {
    try {
      process.kill(state.pid!);
    } catch {
      // already gone
    }
  }
  // "Cambiar PIN" forgets the PIN and every phone that used it; otherwise keep it for next time.
  if (req.nextUrl.searchParams.get("reset") === "1") fs.rmSync(ACCESS_FILE, { force: true });
  else if (state.pid) fs.writeFileSync(ACCESS_FILE, JSON.stringify({ ...state, pid: undefined }, null, 2));
  return NextResponse.json({ running: false });
}
