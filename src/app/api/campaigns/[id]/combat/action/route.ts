import { NextRequest, NextResponse } from "next/server";
import { runDeterministicCombatAction } from "@/lib/ai/engine";
import {
  BattlemapBiome,
  BattlemapPropType,
  BattlemapSurfaceType,
  CombatZone,
} from "@/types/game";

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
      type:
        | "weapon_attack"
        | "shove"
        | "cast_spell"
        | "swap_weapon"
        | "move"
        | "grid_move"
        | "move_ability"
        | "toggle_cover"
        | "end_turn"
        | "end_manual"
        | "sync_combatants"
        | "reposition_token"
        | "set_token_asset"
        | "set_map_biome"
        | "set_map_floor"
        | "toggle_prop"
        | "toggle_surface"
        | "roll_damage";
      targetId?: string;
      combatantId?: string;
      spellId?: string;
      weaponId?: string;
      reckless?: boolean;
      zone?: CombatZone;
      x?: number;
      y?: number;
      biome?: BattlemapBiome;
      floorImageUrl?: string | null;
      tokenModelUrl?: string | null;
      tokenImageUrl?: string | null;
      propType?: BattlemapPropType | null;
      surfaceType?: BattlemapSurfaceType | null;
      clientRawRolls?: number[];
      move?: "dodge" | "disengage" | "dash" | "hide" | "second_wind" | "rage" | "potion";
      stream?: boolean;
    };

    if (body.stream) {
      const stream = new ReadableStream({
        async start(controller) {
          try {
            const outcome = await runDeterministicCombatAction({
              campaignId: id,
              action: body,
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
                    : "Error ejecutando acción de combate.",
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

    const outcome = await runDeterministicCombatAction({
      campaignId: id,
      action: body,
    });
    return NextResponse.json(outcome);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Error ejecutando acción de combate.",
      },
      { status: 400 }
    );
  }
}
