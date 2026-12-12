import { NextRequest, NextResponse } from "next/server";
import { callLLM, detectModels } from "@/lib/ai/providers";
import { getSettings } from "@/lib/db";
import { AIProviderType, AppSettings, RoleModelConfig } from "@/types/game";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action: "detect" | "test";
      provider: AIProviderType;
      baseUrl?: string;
      apiKey?: string;
      model?: string;
      settingsOverride?: Partial<AppSettings>;
    };

    if (body.action === "detect") {
      const models = await detectModels({
        provider: body.provider,
        baseUrl: body.baseUrl,
        apiKey: body.apiKey,
      });
      return NextResponse.json({ models });
    }

    const currentSettings = getSettings();
    const mergedSettings: AppSettings = {
      ...currentSettings,
      ...(body.settingsOverride || {}),
    };

    const config: RoleModelConfig = {
      provider: body.provider,
      baseUrl: body.baseUrl || "",
      model: body.model || "local-model",
      temperature: 0.2,
      maxTokens: 60,
    };

    const started = Date.now();
    const resp = await callLLM({
      config,
      settings: mergedSettings,
      messages: [
        {
          role: "user",
          content:
            "Responde únicamente con la frase corta en español: 'Grimorio listo para la aventura.'",
        },
      ],
    });
    const latencyMs = Date.now() - started;

    return NextResponse.json({
      ok: true,
      reply: resp.text,
      model: resp.model,
      latencyMs,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Error de conexión",
      },
      { status: 400 }
    );
  }
}
