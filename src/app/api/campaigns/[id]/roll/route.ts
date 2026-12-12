import { NextRequest, NextResponse } from "next/server";
import { resolveRollAndContinue } from "@/lib/ai/engine";
import { addMessage, getCampaignBundle, saveCharacter } from "@/lib/db";
import { resolveDeathSave, resolvePendingRoll } from "@/lib/rules";
import { AbilityKey, AdvantageMode, PendingRoll, SkillKey } from "@/types/game";

function sseEvent(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(
    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      advantageOverride?: AdvantageMode;
      stream?: boolean;
      deathSave?: boolean;
      manualRoll?: {
        kind: PendingRoll["kind"];
        label: string;
        ability?: AbilityKey;
        skill?: SkillKey;
        formula?: string;
        advantage?: AdvantageMode;
      };
    };

    if (body.deathSave) {
      const bundle = getCampaignBundle(id);
      if (!bundle) {
        return NextResponse.json({ error: "Campaña no encontrada" }, { status: 404 });
      }
      const res = resolveDeathSave(bundle.character);
      saveCharacter(res.character);
      addMessage(id, "system", `**Salvación contra Muerte:** ${res.statusText}`, {
        rollResult: res.rollResult,
      });
      return NextResponse.json({
        status: "death_save",
        rollResult: res.rollResult,
        bundle: getCampaignBundle(id),
      });
    }

    if (body.manualRoll) {
      const bundle = getCampaignBundle(id);
      if (!bundle) {
        return NextResponse.json(
          { error: "Campaña no encontrada" },
          { status: 404 }
        );
      }
      const result = resolvePendingRoll(bundle.character, {
        id: crypto.randomUUID(),
        kind: body.manualRoll.kind,
        label: body.manualRoll.label,
        ability: body.manualRoll.ability,
        skill: body.manualRoll.skill,
        formula: body.manualRoll.formula,
        advantage: body.manualRoll.advantage || "normal",
        reason: "Tirada manual desde la hoja",
        originalAction: "",
      });

      addMessage(
        id,
        "system",
        `Tirada manual de **${result.label}**: **${result.total}** (${result.diceFormula})`,
        { rollResult: result }
      );

      return NextResponse.json({
        status: "manual",
        rollResult: result,
        bundle: getCampaignBundle(id),
      });
    }

    if (body.stream) {
      const stream = new ReadableStream({
        async start(controller) {
          try {
            const outcome = await resolveRollAndContinue({
              campaignId: id,
              advantageOverride: body.advantageOverride,
              callbacks: {
                onRollResolved: (roll) =>
                  controller.enqueue(sseEvent("roll", { roll })),
                onPhase: (phase) =>
                  controller.enqueue(sseEvent("phase", { phase })),
                onStateChanges: (changes) =>
                  controller.enqueue(sseEvent("state", { changes })),
                onToken: (delta) =>
                  controller.enqueue(sseEvent("token", { delta })),
              },
            });
            controller.enqueue(sseEvent("done", outcome));
          } catch (err) {
            controller.enqueue(
              sseEvent("error", {
                error:
                  err instanceof Error
                    ? err.message
                    : "Error resolviendo la tirada.",
              })
            );
          } finally {
            controller.close();
          }
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    const outcome = await resolveRollAndContinue({
      campaignId: id,
      advantageOverride: body.advantageOverride,
    });
    return NextResponse.json(outcome);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Error resolviendo la tirada de dados.",
      },
      { status: 500 }
    );
  }
}
