import { NextResponse } from "next/server";
import { z } from "zod";
import { buildDeterministicSummary } from "@/lib/agent";
import { applyPatchesToHtml } from "@/lib/patcher";
import {
  buildMarkdownReport,
  buildPrDescription,
  buildScreenReaderWalkthrough,
  buildUnifiedDiff,
} from "@/lib/simulator";
import type { PatchItem } from "@/lib/types";
import { runWcagAudit } from "@/lib/wcag-engine";

const ReverifySchema = z.object({
  originalHtml: z.string().min(1).max(600_000),
  sourceLabel: z.string().min(1).max(200),
  executiveSummary: z.string().max(1500),
  iterations: z.number().int().min(1).max(5).default(1),
  patches: z.array(z.any()).max(200),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = ReverifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid reverify payload." }, { status: 400 });
  }

  const patches = parsed.data.patches as PatchItem[];
  const beforeAudit = runWcagAudit(parsed.data.originalHtml);
  const patchedHtml = applyPatchesToHtml(parsed.data.originalHtml, patches);
  const afterAudit = runWcagAudit(patchedHtml);
  const executiveSummary = buildDeterministicSummary(
    beforeAudit.totalIssues,
    afterAudit.totalIssues,
    beforeAudit.score,
    afterAudit.score,
    beforeAudit.byGroup,
    parsed.data.sourceLabel
  );
  const screenReader = buildScreenReaderWalkthrough(parsed.data.originalHtml, patchedHtml);
  const diff = buildUnifiedDiff(parsed.data.originalHtml, patchedHtml);
  const markdownReport = buildMarkdownReport({
    sourceLabel: parsed.data.sourceLabel,
    beforeAudit,
    afterAudit,
    patches,
    iterations: parsed.data.iterations,
    executiveSummary,
  });
  const prDescription = buildPrDescription({
    sourceLabel: parsed.data.sourceLabel,
    beforeAudit,
    afterAudit,
    patches,
  });

  return NextResponse.json({
    patchedHtml,
    afterAudit,
    executiveSummary,
    screenReader,
    diff,
    markdownReport,
    prDescription,
  });
}
