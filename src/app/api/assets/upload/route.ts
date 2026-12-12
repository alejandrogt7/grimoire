import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

const ASSETS_DIR = path.join(process.cwd(), "data", "assets");
const MAX_BYTES = 20 * 1024 * 1024; // 20 MB max for .glb / images

const ALLOWED_EXTS: Record<string, "glb" | "image"> = {
  ".glb": "glb",
  ".gltf": "glb",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".webp": "image",
};

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Adjunta un archivo (.glb, .gltf, .png, .jpg o .webp)." },
        { status: 400 }
      );
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "El archivo supera el límite de 20 MB." },
        { status: 400 }
      );
    }

    const ext = path.extname(file.name || "").toLowerCase();
    const kind = ALLOWED_EXTS[ext];
    if (!kind) {
      return NextResponse.json(
        { error: `Formato no soportado (${ext || "desconocido"}). Usa .glb, .gltf, .png, .jpg o .webp.` },
        { status: 400 }
      );
    }

    if (!fs.existsSync(ASSETS_DIR)) {
      fs.mkdirSync(ASSETS_DIR, { recursive: true });
    }

    const filename = `${crypto.randomUUID()}${ext}`;
    const fullPath = path.join(ASSETS_DIR, filename);
    const buffer = Buffer.from(await file.arrayBuffer());
    fs.writeFileSync(fullPath, buffer);

    return NextResponse.json({
      url: `/api/assets/${filename}`,
      kind,
      originalName: file.name,
      size: file.size,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error subiendo archivo." },
      { status: 500 }
    );
  }
}
