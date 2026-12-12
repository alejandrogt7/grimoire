import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

const ASSETS_DIR = path.join(process.cwd(), "data", "assets");

const MIME_MAP: Record<string, string> = {
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await context.params;
    const safeName = path.basename(filename);
    if (!safeName || safeName !== filename || safeName.includes("..")) {
      return NextResponse.json({ error: "Archivo inválido." }, { status: 400 });
    }

    const fullPath = path.join(ASSETS_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      return NextResponse.json({ error: "Asset no encontrado." }, { status: 404 });
    }

    const ext = path.extname(safeName).toLowerCase();
    const contentType = MIME_MAP[ext] || "application/octet-stream";
    const data = fs.readFileSync(fullPath);

    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "Error leyendo asset." }, { status: 500 });
  }
}
