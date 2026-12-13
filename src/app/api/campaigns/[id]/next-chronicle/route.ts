import { NextRequest } from "next/server";
import { forgeNextChronicle } from "@/lib/ai/worldForge";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };
      try {
        const bundle = await forgeNextChronicle(id, {
          onProgress: (progress) => send("progress", progress),
        });
        send("done", { bundle });
      } catch (err) {
        send("error", {
          error:
            err instanceof Error
              ? err.message
              : "Error forjando la siguiente crónica.",
        });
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
