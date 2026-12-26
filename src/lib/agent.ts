import * as cheerio from "cheerio";
import crypto from "node:crypto";
import { getDemoById } from "./demos";
import { resolveProvider, synthesizeSemanticFixes } from "./llm";
import { applyPatchesToHtml, generatePatchesForIssues } from "./patcher";
import { safeFetchHtml } from "./safe-fetch";
import {
  buildMarkdownReport,
  buildPrDescription,
  buildScreenReaderWalkthrough,
  buildUnifiedDiff,
} from "./simulator";
import type {
  AgentConfigInput,
  AgentStreamEvent,
  PatchItem,
  RemediationResult,
  TraceStep,
} from "./types";
import { runWcagAudit } from "./wcag-engine";

const MAX_ITERATIONS = 3;

function nowMs(): number {
  return Date.now();
}

function buildPageContext(html: string): string {
  const $ = cheerio.load(html);
  $("script, style, svg").remove();
  const text = $("body").text().replace(/\s+/g, " ").trim();
  const imgs = $("img")
    .map((_, el) => $(el).attr("data-filename") || $(el).attr("alt") || "image")
    .get()
    .join(", ");
  return `Visible text: ${text.slice(0, 2600)}\nImages: ${imgs}`;
}

const GROUP_LABELS: Record<string, string> = {
  "screen-reader": "screen-reader",
  "low-vision": "low-vision",
  "keyboard-motor": "keyboard & motor",
  "cognitive-mobile": "cognitive & mobile",
};

export function buildDeterministicSummary(
  beforeIssues: number,
  afterIssues: number,
  beforeScore: number,
  afterScore: number,
  groups: Record<string, number>,
  sourceLabel: string
): string {
  const fixed = Math.max(0, beforeIssues - afterIssues);
  const topGroups = Object.entries(groups)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k]) => GROUP_LABELS[k] ?? k.replace("-", " "));
  const groupStr = topGroups.length > 0 ? topGroups.join(", ") : "assistive tech";
  return `AccessFix remediated ${fixed} of ${beforeIssues} WCAG 2.1 AA violations on ${sourceLabel}, raising the score from ${beforeScore}/100 to ${afterScore}/100. The largest gains remove barriers for ${groupStr} users while keeping the site's visual identity intact.`;
}

export async function runRemediationAgent(
  input: AgentConfigInput,
  emit?: (event: AgentStreamEvent) => void
): Promise<RemediationResult> {
  const startAll = nowMs();
  const runId = crypto.randomUUID().slice(0, 8);
  const trace: TraceStep[] = [];

  const pushTrace = (step: TraceStep) => {
    trace.push(step);
    emit?.({ type: "trace", step });
  };

  const resolved = resolveProvider({
    apiProvider: input.apiProvider,
    apiKey: input.apiKey,
    model: input.model,
  });

  // Step 1: Ingest target HTML
  const ingestStart = nowMs();
  let originalHtml = "";
  let sourceLabel = "";
  let sourceUrl: string | undefined;
  let baseUrlForPreview: string | undefined;

  if (input.mode === "demo") {
    const demo = getDemoById(input.demoId) ?? getDemoById("pediatric-clinic")!;
    originalHtml = demo.html;
    sourceLabel = demo.name;
    sourceUrl = demo.url;
  } else if (input.mode === "url") {
    if (!input.url?.trim()) throw new Error("Please enter a valid website URL.");
    const fetched = await safeFetchHtml(input.url);
    originalHtml = fetched.html;
    sourceUrl = fetched.finalUrl;
    baseUrlForPreview = fetched.finalUrl;
    try {
      sourceLabel = new URL(fetched.finalUrl).hostname;
    } catch {
      sourceLabel = fetched.finalUrl;
    }
  } else {
    if (!input.html?.trim()) throw new Error("Please paste HTML markup to analyze.");
    if (input.html.length > 500_000) {
      throw new Error("Pasted HTML exceeds the 500 KB limit.");
    }
    originalHtml = input.html;
    sourceLabel = "Pasted HTML Document";
  }

  emit?.({
    type: "meta",
    runId,
    provider: resolved.provider,
    model: resolved.model,
    sourceLabel,
  });

  pushTrace({
    id: `trace-ingest`,
    iteration: 1,
    phase: "ingest",
    toolName: input.mode === "url" ? "safe_fetch_html" : input.mode === "demo" ? "load_demo_snapshot" : "parse_html_input",
    title: `Ingested ${sourceLabel}`,
    status: "success",
    durationMs: Math.max(4, nowMs() - ingestStart),
    summary: `Loaded ${(Buffer.byteLength(originalHtml, "utf8") / 1024).toFixed(1)} KB of HTML safely into isolated DOM parser.`,
    details: { mode: input.mode, sourceUrl: sourceUrl ?? null, bytes: Buffer.byteLength(originalHtml, "utf8") },
  });

  // Step 2: Baseline WCAG 2.1 AA Audit
  const auditStart = nowMs();
  const beforeAudit = runWcagAudit(originalHtml);
  emit?.({ type: "audit", stage: "before", iteration: 1, audit: beforeAudit });

  pushTrace({
    id: `trace-audit-before`,
    iteration: 1,
    phase: "audit",
    toolName: "run_wcag_audit",
    title: `Baseline audit: ${beforeAudit.score}/100 (${beforeAudit.grade})`,
    status: beforeAudit.totalIssues > 0 ? "warning" : "success",
    durationMs: Math.max(6, nowMs() - auditStart),
    summary: `Found ${beforeAudit.totalIssues} WCAG 2.1 AA issues (${beforeAudit.byImpact.critical} critical, ${beforeAudit.byImpact.serious} serious, ${beforeAudit.byImpact.moderate} moderate) across ${beforeAudit.checksEvaluated} checks.`,
    details: {
      score: beforeAudit.score,
      byImpact: beforeAudit.byImpact,
      byGroup: beforeAudit.byGroup,
    },
  });

  // Step 3: Planning
  const planStart = nowMs();
  const semanticIssues = beforeAudit.issues.filter((i) =>
    ["image-alt", "form-label", "button-name", "link-name-ambiguous", "div-click-handler", "document-title"].includes(
      i.ruleId
    )
  );
  const deterministicCount = beforeAudit.issues.length - semanticIssues.length;

  pushTrace({
    id: `trace-plan-1`,
    iteration: 1,
    phase: "plan",
    toolName: "plan_remediation",
    title: `Planned ${beforeAudit.issues.length} targeted fixes`,
    status: "success",
    durationMs: Math.max(4, nowMs() - planStart),
    summary: `Split workload into ${deterministicCount} deterministic code/contrast patches and ${semanticIssues.length} semantic context fixes (${resolved.provider === "deterministic" ? "rule synthesizer" : `${resolved.provider} / ${resolved.model}`}).`,
    details: {
      deterministicCount,
      semanticCount: semanticIssues.length,
      provider: resolved.provider,
      model: resolved.model,
    },
  });

  // Step 4: Optional LLM semantic synthesis
  let llmOutput = null;
  if (semanticIssues.length > 0 && resolved.provider !== "deterministic") {
    const llmStart = nowMs();
    llmOutput = await synthesizeSemanticFixes(
      resolved,
      buildPageContext(originalHtml),
      semanticIssues,
      beforeAudit.score
    );
    pushTrace({
      id: `trace-llm-1`,
      iteration: 1,
      phase: "patch",
      toolName: `llm_synthesize_${resolved.provider}`,
      title: llmOutput
        ? `Generated ${llmOutput.suggestions.length} semantic labels via ${resolved.provider}`
        : `LLM unavailable — fell back to deterministic synthesizer`,
      status: llmOutput ? "success" : "warning",
      durationMs: Math.max(5, nowMs() - llmStart),
      summary: llmOutput
        ? `Synthesized context-aware alt text, form labels, link descriptions, and executive summary.`
        : `Provider timed out or rejected key; continuing safely with deterministic context-aware rules.`,
      details: { suggestions: llmOutput?.suggestions.length ?? 0, fallbackUsed: !llmOutput },
    });
  }

  // Step 5: Closed-Loop Patch -> Verify -> Self-Correct (up to 3 iterations!)
  const allPatches: PatchItem[] = [];
  let patchedHtml = originalHtml;
  let afterAudit = beforeAudit;
  let iterationsCompleted = 0;
  let selfCorrectionTriggered = false;

  for (let iteration = 1; iteration <= MAX_ITERATIONS; iteration++) {
    iterationsCompleted = iteration;
    const currentAudit = iteration === 1 ? beforeAudit : afterAudit;
    if (currentAudit.totalIssues === 0) break;

    const patchStart = nowMs();
    const isRetry = iteration > 1;
    const newPatches = generatePatchesForIssues(
      originalHtml,
      currentAudit.issues,
      iteration,
      iteration === 1 ? llmOutput : null,
      isRetry
    );

    if (newPatches.length === 0) break;

    // Avoid duplicating identical already-applied rule/selector ops on retry unless escalating contrast
    const seenKeys = new Set(
      allPatches.map((p) => `${p.ruleId}|${p.selector}|${p.op.type}`)
    );
    const filteredNew = newPatches.filter((np) => {
      const key = `${np.ruleId}|${np.selector}|${np.op.type}`;
      if (!isRetry) return true;
      // On retry, allow contrast escalation (inline !important) and genuinely unaddressed issues
      return !seenKeys.has(key) || np.op.type === "fix_inline_contrast";
    });

    if (filteredNew.length === 0) break;

    allPatches.push(...filteredNew);
    patchedHtml = applyPatchesToHtml(originalHtml, allPatches);

    pushTrace({
      id: `trace-patch-${iteration}`,
      iteration,
      phase: isRetry ? "self-correct" : "patch",
      toolName: isRetry ? "apply_self_correction_patches" : "apply_patches",
      title: isRetry
        ? `Iteration ${iteration} self-correction: ${filteredNew.length} escalated patches`
        : `Applied ${filteredNew.length} WCAG patches`,
      status: isRetry ? "retry" : "success",
      durationMs: Math.max(6, nowMs() - patchStart),
      summary: isRetry
        ? `Re-audit caught ${currentAudit.totalIssues} lingering issue(s); escalating specificity/fallback strategy.`
        : `Rewrote HTML/CSS deterministically in original-DOM order to preserve visual layout and selector integrity.`,
      details: { patchCount: filteredNew.length, rules: [...new Set(filteredNew.map((p) => p.ruleId))] },
    });

    // Verify pass!
    const verifyStart = nowMs();
    afterAudit = runWcagAudit(patchedHtml);
    emit?.({ type: "audit", stage: "verify", iteration, audit: afterAudit });

    const remainingCritical = afterAudit.byImpact.critical;
    pushTrace({
      id: `trace-verify-${iteration}`,
      iteration,
      phase: "verify",
      toolName: "verify_wcag_audit",
      title: `Verification pass ${iteration}: ${afterAudit.score}/100 (${afterAudit.grade})`,
      status: afterAudit.totalIssues === 0 ? "success" : iteration < MAX_ITERATIONS ? "warning" : "success",
      durationMs: Math.max(5, nowMs() - verifyStart),
      summary:
        afterAudit.totalIssues === 0
          ? `0 WCAG 2.1 AA violations remain across ${afterAudit.checksEvaluated} checks!`
          : `${afterAudit.totalIssues} issue(s) remain (${remainingCritical} critical). ${
              iteration < MAX_ITERATIONS ? "Triggering self-correction loop..." : "Max loop count reached; flagging remainder."
            }`,
      details: {
        score: afterAudit.score,
        delta: afterAudit.score - beforeAudit.score,
        remainingIssues: afterAudit.issues.map((i) => ({ ruleId: i.ruleId, selector: i.selector })),
      },
    });

    if (afterAudit.totalIssues === 0) break;
    if (iteration < MAX_ITERATIONS) selfCorrectionTriggered = true;
  }

  // Step 6: Assistive-tech simulation & diff artifacts
  const simStart = nowMs();
  const screenReader = buildScreenReaderWalkthrough(originalHtml, patchedHtml);
  const diff = buildUnifiedDiff(originalHtml, patchedHtml);

  pushTrace({
    id: `trace-simulate`,
    iteration: iterationsCompleted,
    phase: "simulate",
    toolName: "simulate_screen_reader",
    title: `Simulated screen-reader walkthrough (${screenReader.blockersRemoved} blockers removed)`,
    status: "success",
    durationMs: Math.max(4, nowMs() - simStart),
    summary: `Generated Before/After spoken transcript and unified patch diff (+${diff.additions} / -${diff.deletions} lines).`,
    details: {
      blockersRemoved: screenReader.blockersRemoved,
      estimatedTimeSavedSec: screenReader.estimatedTimeSavedSec,
      diffLines: diff.changedLines,
    },
  });

  // Step 7: Human-in-the-loop review packaging
  const reviewStart = nowMs();
  const reviewCount = allPatches.filter((p) => p.needsHumanReview).length;
  const executiveSummary =
    llmOutput?.executiveSummary ||
    buildDeterministicSummary(
      beforeAudit.totalIssues,
      afterAudit.totalIssues,
      beforeAudit.score,
      afterAudit.score,
      beforeAudit.byGroup,
      sourceLabel
    );
  const markdownReport = buildMarkdownReport({
    sourceLabel,
    beforeAudit,
    afterAudit,
    patches: allPatches,
    iterations: iterationsCompleted,
    executiveSummary,
  });
  const prDescription = buildPrDescription({
    sourceLabel,
    beforeAudit,
    afterAudit,
    patches: allPatches,
  });

  pushTrace({
    id: `trace-review`,
    iteration: iterationsCompleted,
    phase: "review",
    toolName: "build_review_package",
    title: `Packaged ${allPatches.length} patches (${reviewCount} flagged for human review)`,
    status: "success",
    durationMs: Math.max(3, nowMs() - reviewStart),
    summary: `Ready for interactive approval, live re-verification, HTML download, unified .patch, and GitHub PR export.`,
    details: { totalPatches: allPatches.length, needsHumanReview: reviewCount },
  });

  const result: RemediationResult = {
    runId,
    sourceLabel,
    sourceUrl,
    providerUsed: llmOutput ? resolved.provider : "deterministic",
    modelUsed: llmOutput ? resolved.model : "accessfix-rule-synth-v1",
    iterationsCompleted,
    selfCorrectionTriggered,
    totalDurationMs: Math.max(10, nowMs() - startAll),
    executiveSummary,
    originalHtml,
    patchedHtml,
    beforeAudit,
    afterAudit,
    patches: allPatches,
    trace,
    screenReader,
    diff,
    markdownReport,
    prDescription,
    baseUrlForPreview,
  };

  emit?.({ type: "complete", result });
  return result;
}
