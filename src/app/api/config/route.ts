import { connection, NextResponse } from "next/server";
import { resolveProvider } from "@/lib/llm";

export async function GET() {
  await connection();
  const resolved = resolveProvider();
  return NextResponse.json({
    provider: resolved.provider,
    model: resolved.model,
    hasServerKey: resolved.provider !== "deterministic",
  });
}
