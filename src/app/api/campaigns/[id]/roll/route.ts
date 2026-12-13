import { NextRequest, NextResponse } from "next/server";
import { resolveRollAndContinue } from "@/lib/ai/engine";
import { addMessage, getCampaignBundle, saveCharacter, updateCampaign } from "@/lib/db";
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
      clientRawRolls?: number[];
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
      const res = resolveDeathSave(bundle.character, body.clientRawRolls?.[0]);
      saveCharacter(res.character);
      // Sync recovered HP back into active combat state so the player can act immediately!
      if (bundle.campaign.combatState.active) {
        const nextCombat = structuredClone(bundle.campaign.combatState);
        const pUnit = nextCombat.combatants.find((c) => c.kind === "player");
        if (pUnit) {
          pUnit.currentHp = res.character.currentHp;
          pUnit.conditions = [...res.character.conditions];
        }
        if (res.character.currentHp > 0 && nextCombat.actionEconomy) {
          nextCombat.actionEconomy.actionUsed = false;
          nextCombat.actionEconomy.bonusActionUsed = false;
          nextCombat.actionEconomy.movementFtRemaining = Math.floor((res.character.speed || 30) / 2);
          nextCombat.actionEconomy.movementRemaining = 1;
          nextCombat.actionEconomy.movementUsed = false;
        }
        updateCampaign(id, { combatState: nextCombat });
      }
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
      const result = resolvePendingRoll(
        bundle.character,
        {
          id: crypto.randomUUID(),
          kind: body.manualRoll.kind,
          label: body.manualRoll.label,
          ability: body.manualRoll.ability,
          skill: body.manualRoll.skill,
          formula: body.manualRoll.formula,
          advantage: body.manualRoll.advantage || "normal",
          reason: "Tirada manual desde la hoja",
          originalAction: "",
        },
        undefined,
        body.clientRawRolls
      );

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
              clientRawRolls: body.clientRawRolls,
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
      clientRawRolls: body.clientRawRolls,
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
