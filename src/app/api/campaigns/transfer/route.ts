import { NextRequest, NextResponse } from "next/server";
import { getCampaignBundle, importCampaignBundle } from "@/lib/db";
import { CampaignBundle } from "@/types/game";

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Falta parámetro id" }, { status: 400 });
  }
  const bundle = getCampaignBundle(id);
  if (!bundle) {
    return NextResponse.json({ error: "Campaña no encontrada" }, { status: 404 });
  }
  const safeName = bundle.campaign.title
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/gi, "-")
    .replace(/^-|-$/g, "");

  return new Response(
    JSON.stringify(
      {
        format: "grimoire-campaign",
        version: 2,
        exportedAt: new Date().toISOString(),
        bundle,
      },
      null,
      2
    ),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeName || "campaign"}.grimoire.json"`,
      },
    }
  );
}

export async function POST(req: NextRequest) {
  try {
    const raw = (await req.json()) as { bundle?: CampaignBundle } & Partial<CampaignBundle>;
    const bundle = raw.bundle || (raw.campaign && raw.character ? (raw as CampaignBundle) : null);
    if (!bundle?.campaign || !bundle?.character) {
      return NextResponse.json(
        { error: "Archivo .grimoire.json inválido: faltan campaign o character." },
        { status: 400 }
      );
    }
    const imported = importCampaignBundle(bundle);
    return NextResponse.json({ bundle: imported }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error importando campaña" },
      { status: 400 }
    );
  }
}
