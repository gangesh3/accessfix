import * as cheerio from "cheerio";
import { createTwoFilesPatch } from "diff";
import type {
  AuditReport,
  DiffStats,
  PatchItem,
  ScreenReaderStep,
  ScreenReaderWalkthrough,
} from "./types";

function buildScreenReaderTrace(html: string): ScreenReaderStep[] {
  const $ = cheerio.load(html);
  const steps: ScreenReaderStep[] = [];
  let idx = 1;

  const lang = $("html").attr("lang")?.trim();
  const title = $("head title").first().text().trim();
  steps.push({
    index: idx++,
    role: "document",
    announcement: title
      ? `${title}, web document${lang ? `, language: ${lang}` : ""}`
      : `Untitled page, web document${lang ? "" : " (warning: unknown language voice)"}`,
    severity: title && lang ? "good" : "bad",
    issueNote:
      !title && !lang
        ? "Missing <title> and lang attribute — blind visitor has no orientation."
        : !title
        ? "Missing <title>."
        : !lang
        ? "Missing lang attribute."
        : undefined,
  });

  const skip = $("a.af-skip-link, a[href='#main-content']").first();
  if (skip.length) {
    steps.push({
      index: idx++,
      role: "link",
      announcement: `"${skip.text().trim()}", internal link`,
      severity: "good",
    });
  }

  const main = $("main, [role='main']").first();
  if (main.length) {
    steps.push({
      index: idx++,
      role: "landmark",
      announcement: "Main landmark region entered",
      severity: "good",
    });
  }

  $("h1, h2, h3, h4, img, a[href], input, select, textarea, button, div[onclick], span[onclick], table")
    .slice(0, 14)
    .each((_, el) => {
      const tag = el.tagName.toLowerCase();
      if (tag === "a" && $(el).hasClass("af-skip-link")) return;

      if (/^h[1-6]$/.test(tag)) {
        const level = tag.slice(1);
        steps.push({
          index: idx++,
          role: `heading ${level}`,
          announcement: `"${$(el).text().replace(/\s+/g, " ").trim().slice(0, 60)}", heading level ${level}`,
          severity: "good",
        });
        return;
      }

      if (tag === "img") {
        const alt = $(el).attr("alt");
        if (alt === undefined) {
          steps.push({
            index: idx++,
            role: "graphic",
            announcement: `"unlabelled graphic" (${$(el).attr("data-filename") ?? "raw image URL"})`,
            severity: "bad",
            issueNote: "Missing alt attribute.",
          });
        } else if (/\.(png|jpe?g|webp|gif)$/i.test(alt)) {
          steps.push({
            index: idx++,
            role: "graphic",
            announcement: `"${alt}", graphic`,
            severity: "bad",
            issueNote: "Raw camera/file name announced instead of description.",
          });
        } else {
          steps.push({
            index: idx++,
            role: "graphic",
            announcement: `"${alt}", graphic`,
            severity: "good",
          });
        }
        return;
      }

      if (tag === "input" || tag === "select" || tag === "textarea") {
        const type = ($(el).attr("type") ?? tag).toLowerCase();
        if (type === "hidden") return;
        const id = $(el).attr("id")?.trim();
        const label = id ? $(`label[for="${id}"]`).first().text().trim() : "";
        const aria = $(el).attr("aria-label")?.trim();
        const name = label || aria;
        if (name) {
          steps.push({
            index: idx++,
            role: tag === "select" ? "combobox" : "textbox",
            announcement: `"${name}", ${tag === "select" ? "menu popup" : `edit text (${type})`}`,
            severity: "good",
          });
        } else {
          steps.push({
            index: idx++,
            role: tag === "select" ? "combobox" : "textbox",
            announcement: `"unlabelled edit field"`,
            severity: "bad",
            issueNote: "No persistent <label> — disappearing placeholder fails assistive tech.",
          });
        }
        return;
      }

      if (tag === "button") {
        const label =
          $(el).attr("aria-label")?.trim() || $(el).text().replace(/\s+/g, " ").trim();
        steps.push({
          index: idx++,
          role: "button",
          announcement: label ? `"${label}", button` : `"button" (no accessible name)`,
          severity: label ? "good" : "bad",
          issueNote: label ? undefined : "User cannot tell what this icon button does.",
        });
        return;
      }

      if (tag === "div" || tag === "span") {
        const role = $(el).attr("role");
        const tabindex = $(el).attr("tabindex");
        const label =
          $(el).attr("aria-label")?.trim() || $(el).text().replace(/\s+/g, " ").trim();
        if (role === "button" && tabindex !== undefined) {
          steps.push({
            index: idx++,
            role: "button",
            announcement: `"${label}", button (Enter/Space enabled)`,
            severity: "good",
          });
        } else {
          steps.push({
            index: idx++,
            role: "unreachable",
            announcement: `(skipped by Tab key) "${label.slice(0, 40)}"`,
            severity: "bad",
            issueNote: "Mouse-only <div>/<span> — invisible to keyboard navigation.",
          });
        }
        return;
      }

      if (tag === "a") {
        const label =
          $(el).attr("aria-label")?.trim() || $(el).text().replace(/\s+/g, " ").trim();
        const vague = /^(click here|here|read more|more|learn more)$/i.test(label);
        steps.push({
          index: idx++,
          role: "link",
          announcement: `"${label || "empty link"}", link`,
          severity: !label || vague ? "warn" : "good",
          issueNote: vague ? "Ambiguous out of context." : undefined,
        });
        return;
      }

      if (tag === "table") {
        const hasTh = $(el).find("th").length > 0;
        steps.push({
          index: idx++,
          role: "table",
          announcement: hasTh
            ? `Data table with ${$(el).find("th").length} column headers announced per cell`
            : `Layout/unheaded table — cell values read without column names`,
          severity: hasTh ? "good" : "bad",
          issueNote: hasTh ? undefined : "Missing <th scope=\"col\"> header associations.",
        });
      }
    });

  return steps;
}

export function buildScreenReaderWalkthrough(
  originalHtml: string,
  patchedHtml: string
): ScreenReaderWalkthrough {
  const before = buildScreenReaderTrace(originalHtml);
  const after = buildScreenReaderTrace(patchedHtml);
  const badBefore = before.filter((s) => s.severity !== "good").length;
  const badAfter = after.filter((s) => s.severity !== "good").length;
  const blockersRemoved = Math.max(0, badBefore - badAfter);
  return {
    before,
    after,
    blockersRemoved,
    estimatedTimeSavedSec: Math.max(8, blockersRemoved * 14),
  };
}

export function buildUnifiedDiff(originalHtml: string, patchedHtml: string): DiffStats {
  const cleanBefore = originalHtml.replace(/\r\n/g, "\n").trim() + "\n";
  const cleanAfter = patchedHtml.replace(/\r\n/g, "\n").trim() + "\n";
  const unifiedDiff = createTwoFilesPatch(
    "original.html",
    "accessfix-patched.html",
    cleanBefore,
    cleanAfter,
    "before remediation",
    "after AccessFix"
  );
  let additions = 0;
  let deletions = 0;
  for (const line of unifiedDiff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions++;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
  }
  return {
    additions,
    deletions,
    changedLines: additions + deletions,
    unifiedDiff,
  };
}

export function buildMarkdownReport(opts: {
  sourceLabel: string;
  beforeAudit: AuditReport;
  afterAudit: AuditReport;
  patches: PatchItem[];
  iterations: number;
  executiveSummary: string;
}): string {
  const enabled = opts.patches.filter((p) => p.enabled);
  const needsReview = enabled.filter((p) => p.needsHumanReview);
  const lines = [
    `# AccessFix WCAG 2.1 AA Remediation Report`,
    ``,
    `**Target:** ${opts.sourceLabel}`,
    `**Score Improvement:** **${opts.beforeAudit.score}/100 (${opts.beforeAudit.grade}) → ${opts.afterAudit.score}/100 (${opts.afterAudit.grade})**`,
    `**Issues Resolved:** ${Math.max(0, opts.beforeAudit.totalIssues - opts.afterAudit.totalIssues)} / ${opts.beforeAudit.totalIssues}`,
    `**Autonomous Verification Passes:** ${opts.iterations}`,
    ``,
    `## Executive Summary`,
    opts.executiveSummary,
    ``,
    `## Before vs After Breakdown`,
    `| Severity | Before | After |`,
    `| --- | ---: | ---: |`,
    `| Critical | ${opts.beforeAudit.byImpact.critical} | ${opts.afterAudit.byImpact.critical} |`,
    `| Serious | ${opts.beforeAudit.byImpact.serious} | ${opts.afterAudit.byImpact.serious} |`,
    `| Moderate | ${opts.beforeAudit.byImpact.moderate} | ${opts.afterAudit.byImpact.moderate} |`,
    `| **Total** | **${opts.beforeAudit.totalIssues}** | **${opts.afterAudit.totalIssues}** |`,
    ``,
    `## Applied Patches (${enabled.length})`,
    ...enabled.map(
      (p) =>
        `- **${p.title}** (\`${p.wcagCriterion}\` · ${p.impact.toUpperCase()} · ${p.source === "ai" ? "AI" : "Deterministic"}${p.needsHumanReview ? " · *Review Recommended*" : ""})`
    ),
    ``,
    ...(needsReview.length
      ? [
          `## Human Review Checklist (${needsReview.length})`,
          ...needsReview.map(
            (p) => `- [ ] ${p.title}: ${p.reviewNote ?? "Confirm generated text accuracy."}`
          ),
        ]
      : []),
    ``,
    `---`,
    `_Generated autonomously by AccessFix — verify visually and with real assistive tech before production release._`,
  ];
  return lines.join("\n");
}

export function buildPrDescription(opts: {
  sourceLabel: string;
  beforeAudit: AuditReport;
  afterAudit: AuditReport;
  patches: PatchItem[];
}): string {
  const enabled = opts.patches.filter((p) => p.enabled);
  const delta = opts.afterAudit.score - opts.beforeAudit.score;
  return [
    `## Accessibility Fix: Improve ${opts.sourceLabel} (${opts.beforeAudit.score} → ${opts.afterAudit.score}/100)`,
    ``,
    `Resolves **${Math.max(0, opts.beforeAudit.totalIssues - opts.afterAudit.totalIssues)} WCAG 2.1 AA violations** (+${delta} score pts) using verified, minimal HTML/CSS patches.`,
    ``,
    `### What Changed`,
    ...enabled.slice(0, 18).map((p) => `- \`${p.wcagCriterion}\`: ${p.title}`),
    ...(enabled.length > 18 ? [`- ...and ${enabled.length - 18} more patches.`] : []),
    ``,
    `### Verification`,
    `- Re-audited patched HTML through deterministic WCAG 2.1 AA engine (${opts.afterAudit.totalIssues} remaining findings).`,
    `- Spot-check items marked **Human Review** (alt text wording, button labels, page title).`,
    `- Test keyboard Tab order, focus visibility, and mobile 200% zoom.`,
  ].join("\n");
}
