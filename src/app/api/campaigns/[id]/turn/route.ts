import { NextRequest, NextResponse } from "next/server";
import { processOocMessage, processPlayerAction } from "@/lib/ai/engine";
import { deleteLastTurn, getCampaignBundle } from "@/lib/db";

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
      actionText: string;
      skipRollCheck?: boolean;
      stream?: boolean;
      isOoc?: boolean;
    };

    if (!body.actionText?.trim()) {
      return NextResponse.json(
        { error: "Escribe una acción antes de enviar." },
        { status: 400 }
      );
    }

    if (body.stream) {
      const stream = new ReadableStream({
        async start(controller) {
          try {
            const outcome = body.isOoc
              ? await processOocMessage({
                  campaignId: id,
                  question: body.actionText.trim(),
                  callbacks: {
                    onPhase: (phase) => controller.enqueue(sseEvent("phase", { phase })),
                    onToken: (delta) => controller.enqueue(sseEvent("token", { delta })),
                  },
                })
              : await processPlayerAction({
                  campaignId: id,
                  actionText: body.actionText.trim(),
                  skipRollCheck: body.skipRollCheck,
                  callbacks: {
                    onPhase: (phase) => controller.enqueue(sseEvent("phase", { phase })),
                    onStateChanges: (changes) =>
                      controller.enqueue(sseEvent("state", { changes })),
                    onToken: (delta) => controller.enqueue(sseEvent("token", { delta })),
                  },
                });
            controller.enqueue(sseEvent("done", outcome));
          } catch (err) {
            controller.enqueue(
              sseEvent("error", {
                error:
                  err instanceof Error
                    ? err.message
                    : "Error procesando el turno.",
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

    const outcome = await processPlayerAction({
      campaignId: id,
      actionText: body.actionText.trim(),
      skipRollCheck: body.skipRollCheck,
    });

    return NextResponse.json(outcome);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Error procesando el turno de la campaña.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const result = deleteLastTurn(id);
  return NextResponse.json({
    restoredFromSnapshot: result.restoredFromSnapshot,
    bundle: getCampaignBundle(id),
  });
}
