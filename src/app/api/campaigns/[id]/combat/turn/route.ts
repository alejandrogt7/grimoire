import { NextRequest, NextResponse } from "next/server";
import { advanceCombatTurnsWithNarration } from "@/lib/ai/engine";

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
    const body = (await req.json().catch(() => ({}))) as {
      fromEndPlayerTurn?: boolean;
      stream?: boolean;
    };

    const fromEndPlayerTurn = body.fromEndPlayerTurn !== false;

    if (body.stream) {
      const stream = new ReadableStream({
        async start(controller) {
          try {
            const outcome = await advanceCombatTurnsWithNarration({
              campaignId: id,
              fromEndPlayerTurn,
              callbacks: {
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
                    : "Error avanzando el turno de combate.",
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

    const outcome = await advanceCombatTurnsWithNarration({
      campaignId: id,
      fromEndPlayerTurn,
    });
    return NextResponse.json(outcome);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Error avanzando el turno de combate.",
      },
      { status: 500 }
    );
  }
}
