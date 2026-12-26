import { z } from "zod";
import { runRemediationAgent } from "@/lib/agent";
import type { AgentStreamEvent } from "@/lib/types";

export const maxDuration = 60;

const RunRequestSchema = z.object({
  mode: z.enum(["demo", "url", "html"]),
  demoId: z.string().max(80).optional(),
  url: z.string().max(2048).optional(),
  html: z.string().max(500_000).optional(),
  apiProvider: z.enum(["auto", "gemini", "openai", "anthropic"]).optional(),
  apiKey: z.string().max(300).optional(),
  model: z.string().max(100).optional(),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON request body." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const parsed = RunRequestSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({ error: "Invalid input parameters.", details: parsed.error.flatten() }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: AgentStreamEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // client disconnected
        }
      };

      try {
        await runRemediationAgent(parsed.data, send);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Agent encountered an unexpected error.";
        send({ type: "error", message });
      } finally {
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
