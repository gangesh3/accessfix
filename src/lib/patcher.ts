import * as cheerio from "cheerio";
import { solveAccessibleForeground } from "./color";
import type { LlmSynthesisOutput } from "./llm";
import type { PatchItem, PatchOperation, WcagIssue } from "./types";

function titleFromFilename(raw?: string): string {
  if (!raw) return "";
  const cleaned = raw
    .replace(/^.*\//, "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/\b(img|dsc|pxl|photo|pic|image|202\d)[_-]*/gi, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function deterministicAltText(issue: WcagIssue): string {
  const hint = issue.evidence.contextHint ?? "";
  const fileMatch = hint.match(/filename:\s*([^|]+)/i);
  const fromFile = titleFromFilename(fileMatch?.[1] ?? issue.evidence.attrValue);
  if (fromFile && fromFile.length >= 4) {
    if (/dr\s+/i.test(fromFile)) return `Portrait of ${fromFile}`;
    if (/chart|graph|schedule/i.test(fromFile)) return `Visual chart showing ${fromFile}`;
    return fromFile;
  }
  const headingMatch = hint.match(/heading:\s*([^|]+)/i);
  if (headingMatch?.[1]) {
    return `Illustration for ${headingMatch[1].trim()}`;
  }
  const surroundingMatch = hint.match(/surrounding:\s*([^|]+)/i);
  if (surroundingMatch?.[1]) {
    const firstWords = surroundingMatch[1].trim().split(/\s+/).slice(0, 6).join(" ");
    if (firstWords.length >= 4) return `Illustration supporting ${firstWords}`;
  }
  return "Informative section illustration";
}

function deterministicFormLabel(issue: WcagIssue): string {
  const raw = issue.evidence.placeholder || issue.evidence.attrName || "";
  if (raw) {
    const cleaned = raw
      .replace(/[_-]+/g, " ")
      .replace(/\s*\(e\.g\.[^)]*\)/i, "")
      .trim();
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  return `Input field (${issue.evidence.tagName ?? "text"})`;
}

function deterministicLinkText(issue: WcagIssue): string {
  const href = (issue.evidence.href ?? "").trim();
  if (href.startsWith("#") && href.length > 1) {
    const target = href.slice(1).replace(/[_-]+/g, " ");
    return `Jump to ${target}`;
  }
  const pathMatch = href.match(/\/([a-z0-9_-]+)(?:\/)?$/i);
  if (pathMatch?.[1]) {
    const slug = pathMatch[1].replace(/[_-]+/g, " ");
    return `View ${slug}`;
  }
  const hint = issue.evidence.contextHint ?? "";
  const headingMatch = hint.match(/heading:\s*([^|]+)/i);
  if (headingMatch?.[1]) {
    return `Explore ${headingMatch[1].trim().slice(0, 32)}`;
  }
  return "View referenced details";
}

function deterministicButtonLabel(issue: WcagIssue): string {
  const titleAttr = issue.evidence.attrValue?.trim();
  if (titleAttr) return titleAttr;
  const snippet = issue.elementSnippet.toLowerCase();
  if (snippet.includes("m6 9v2h12v7") || snippet.includes("print")) return "Print appointment form";
  if (snippet.includes("m21 15v4") || snippet.includes("download")) return "Download statement PDF";
  if (snippet.includes("search")) return "Search";
  if (snippet.includes("close") || snippet.includes("x1=")) return "Action button";
  return "Activate action";
}

function deterministicPageTitle(html: string): string {
  const $ = cheerio.load(html);
  const h1 = $("h1").first().text().replace(/\s+/g, " ").trim();
  const brand = $(".brand, .banner-title, header strong").first().text().replace(/\s+/g, " ").trim();
  if (brand && h1 && brand !== h1) return `${brand} — ${h1}`.slice(0, 80);
  return (brand || h1 || "Accessible Web Page").slice(0, 80);
}

export function generatePatchesForIssues(
  originalHtml: string,
  issues: WcagIssue[],
  iteration: number,
  llmOutput?: LlmSynthesisOutput | null,
  forceImportantContrast = false
): PatchItem[] {
  const aiMap = new Map<string, { text: string; rationale: string; decorative?: boolean }>();
  if (llmOutput) {
    for (const s of llmOutput.suggestions) {
      aiMap.set(s.issueId, s);
    }
  }

  const patches: PatchItem[] = [];
  let labelCounter = 1;
  let dedupeCounter = 2;
  let insertedH1 = false;
  let restoredFocus = false;

  for (const issue of issues) {
    const ai = aiMap.get(issue.id);
    const patchId = `patch-i${iteration}-${issue.id}`;

    switch (issue.ruleId) {
      case "html-has-lang": {
        const op: PatchOperation = { type: "set_html_lang", lang: "en" };
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: 'Add lang="en" to <html>',
          description: "Sets the primary document language so screen readers pick the accurate voice engine.",
          rationale: "Without a lang attribute, assistive tech falls back to OS default pronunciation.",
          selector: "html",
          beforeSnippet: issue.elementSnippet,
          afterSnippet: '<html lang="en">',
          confidence: "high",
          needsHumanReview: false,
          source: "deterministic",
          iteration,
          enabled: true,
          op,
        });
        break;
      }

      case "document-title": {
        const title = llmOutput?.pageTitle || deterministicPageTitle(originalHtml);
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: "Add descriptive <title>",
          description: `Sets document title to "${title}".`,
          rationale: "Helps blind users and tab switchers immediately identify the page purpose.",
          selector: "head",
          beforeSnippet: issue.elementSnippet,
          afterSnippet: `<title>${title}</title>`,
          confidence: ai || llmOutput?.pageTitle ? "high" : "medium",
          needsHumanReview: !llmOutput?.pageTitle,
          reviewNote: "Confirm the page title matches your brand phrasing.",
          source: llmOutput?.pageTitle ? "ai" : "deterministic",
          iteration,
          enabled: true,
          editableField: { label: "Page <title>", value: title, kind: "title" },
          op: { type: "set_title", title },
        });
        break;
      }

      case "meta-viewport-zoom": {
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: "Unlock mobile pinch-to-zoom",
          description: "Replaces zoom-locking viewport meta with responsive user-scalable viewport.",
          rationale: "Restores up to 500% zoom for low-vision visitors on phones and tablets.",
          selector: 'meta[name="viewport"]',
          beforeSnippet: issue.elementSnippet,
          afterSnippet: '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
          confidence: "high",
          needsHumanReview: false,
          source: "deterministic",
          iteration,
          enabled: true,
          op: { type: "fix_viewport" },
        });
        break;
      }

      case "focus-outline-removed": {
        if (restoredFocus) break;
        restoredFocus = true;
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: "Restore high-contrast :focus-visible rings",
          description: "Injects visible 3px cobalt focus outlines for keyboard navigation without affecting mouse clicks.",
          rationale: "Ensures keyboard-only users always know which link, button, or input is active.",
          selector: "style",
          beforeSnippet: issue.elementSnippet,
          afterSnippet: ":focus-visible { outline: 3px solid #1d4ed8 !important; outline-offset: 2px !important; }",
          confidence: "high",
          needsHumanReview: false,
          source: "deterministic",
          iteration,
          enabled: true,
          op: { type: "restore_focus_outline" },
        });
        break;
      }

      case "color-contrast": {
        const fg = issue.evidence.fgColor ?? "#888888";
        const bg = issue.evidence.bgColor ?? "#ffffff";
        const required = issue.evidence.requiredRatio ?? 4.5;
        const solvedFg = solveAccessibleForeground(fg, bg, required + (forceImportantContrast ? 0.4 : 0.25));
        const cssSelector = issue.evidence.cssRuleSelector;
        const op: PatchOperation =
          cssSelector && !forceImportantContrast
            ? {
                type: "fix_css_contrast",
                cssSelector,
                fg: solvedFg,
                bg,
                important: false,
                targetSelector: issue.selector,
              }
            : {
                type: "fix_inline_contrast",
                selector: issue.selector,
                fg: solvedFg,
                bg,
                important: forceImportantContrast,
              };

        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: forceImportantContrast
            ? `Self-correct contrast (${fg} → ${solvedFg})`
            : `Boost text contrast (${fg} → ${solvedFg})`,
          description: `Adjusts foreground color against ${bg} to meet ≥${required.toFixed(1)}:1 ratio while preserving hue.`,
          rationale: forceImportantContrast
            ? "Pass 1 override was shadowed by CSS cascade; applying explicit high-specificity inline fix."
            : "Low-contrast text locks out readers with low vision, color deficiency, or outdoor glare.",
          selector: cssSelector && !forceImportantContrast ? cssSelector : issue.selector,
          beforeSnippet: `color: ${fg}; /* on ${bg} (${issue.evidence.contrastRatio?.toFixed(2)}:1) */`,
          afterSnippet: `color: ${solvedFg}${forceImportantContrast ? " !important" : ""}; /* on ${bg} (WCAG AA pass) */`,
          confidence: "high",
          needsHumanReview: false,
          source: "deterministic",
          iteration,
          enabled: true,
          editableField: { label: "Foreground hex color", value: solvedFg, kind: "color" },
          op,
        });
        break;
      }

      case "image-alt": {
        const alt = ai?.text || deterministicAltText(issue);
        const decorative = ai?.decorative ?? false;
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: issue.evidence.attrName === "alt" ? "Replace filename alt text" : "Add descriptive image alt text",
          description: `Sets alt="${decorative ? "" : alt}" derived from ${ai ? "AI context analysis" : "filename and surrounding heading"}.`,
          rationale: ai?.rationale || "Gives screen-reader users concise visual context instead of silence or raw filenames.",
          selector: issue.selector,
          beforeSnippet: issue.elementSnippet,
          afterSnippet: `<img ... alt="${decorative ? "" : alt}">`,
          confidence: ai ? "high" : "medium",
          needsHumanReview: true,
          reviewNote: "Review generated alt text accuracy against the real visual before publishing.",
          source: ai ? "ai" : "deterministic",
          iteration,
          enabled: true,
          editableField: { label: "Image alt text", value: decorative ? "" : alt, kind: "alt" },
          op: { type: "set_image_alt", selector: issue.selector, alt: decorative ? "" : alt, decorative },
        });
        break;
      }

      case "form-label": {
        const labelText = ai?.text || deterministicFormLabel(issue);
        const generatedId = `af-field-${iteration}-${labelCounter++}`;
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: `Bind <label> for "${labelText}"`,
          description: `Associates a persistent accessible label with this ${issue.evidence.tagName ?? "input"} control.`,
          rationale: ai?.rationale || "Prevents disappearing placeholders from confusing screen-reader and cognitive users.",
          selector: issue.selector,
          beforeSnippet: issue.elementSnippet,
          afterSnippet: `<label for="${generatedId}">${labelText}</label><input id="${generatedId}" ...>`,
          confidence: "high",
          needsHumanReview: !ai,
          reviewNote: "Verify wording matches your clinic/form field terminology.",
          source: ai ? "ai" : "deterministic",
          iteration,
          enabled: true,
          editableField: { label: "Field label text", value: labelText, kind: "label" },
          op: { type: "bind_form_label", selector: issue.selector, labelText, generatedId },
        });
        break;
      }

      case "button-name": {
        const label = ai?.text || deterministicButtonLabel(issue);
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: `Label icon button ("${label}")`,
          description: `Adds aria-label="${label}" so assistive technology announces the button's purpose.`,
          rationale: ai?.rationale || "Icon-only buttons are completely opaque to non-sighted users without aria-label.",
          selector: issue.selector,
          beforeSnippet: issue.elementSnippet,
          afterSnippet: `<button aria-label="${label}" ...>`,
          confidence: ai ? "high" : "medium",
          needsHumanReview: true,
          reviewNote: "Confirm action label accurately describes what clicking the button executes.",
          source: ai ? "ai" : "deterministic",
          iteration,
          enabled: true,
          editableField: { label: "Button aria-label", value: label, kind: "label" },
          op: { type: "set_button_label", selector: issue.selector, label },
        });
        break;
      }

      case "link-name-ambiguous": {
        const label = ai?.text || deterministicLinkText(issue);
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: `Clarify vague link ("${issue.evidence.attrValue || "empty"}" → "${label}")`,
          description: "Adds descriptive destination context via aria-label so link lists make sense out of context.",
          rationale: ai?.rationale || "Screen readers list all page links flat; 'Click here' offers zero destination clue.",
          selector: issue.selector,
          beforeSnippet: issue.elementSnippet,
          afterSnippet: `<a href="${issue.evidence.href ?? "#"}" aria-label="${label}">${issue.evidence.attrValue || label}</a>`,
          confidence: ai ? "high" : "medium",
          needsHumanReview: true,
          reviewNote: "Double-check destination phrasing matches the linked page.",
          source: ai ? "ai" : "deterministic",
          iteration,
          enabled: true,
          editableField: { label: "Link aria-label", value: label, kind: "text" },
          op: { type: "clarify_link_text", selector: issue.selector, label },
        });
        break;
      }

      case "heading-order": {
        if (issue.evidence.headingLevel === 0) {
          if (insertedH1) break;
          insertedH1 = true;
          const title = llmOutput?.pageTitle || deterministicPageTitle(originalHtml);
          patches.push({
            id: patchId,
            issueId: issue.id,
            ruleId: issue.ruleId,
            wcagCriterion: issue.wcagCriterion,
            wcagLevel: issue.wcagLevel,
            impact: issue.impact,
            title: "Add semantic <h1> landmark heading",
            description: `Inserts top-level <h1> ("${title}") at start of main content.`,
            rationale: "Provides immediate page orientation for screen-reader heading jumps.",
            selector: "body",
            beforeSnippet: "(no <h1> present)",
            afterSnippet: `<h1 class="af-main-h1">${title}</h1>`,
            confidence: "medium",
            needsHumanReview: true,
            reviewNote: "Confirm the main page heading matches visual branding.",
            source: llmOutput?.pageTitle ? "ai" : "deterministic",
            iteration,
            enabled: true,
            editableField: { label: "Main <h1> text", value: title, kind: "title" },
            op: { type: "insert_h1", title },
          });
        } else {
          const expected = Math.max(1, Math.min(6, issue.evidence.expectedLevel ?? 2));
          patches.push({
            id: patchId,
            issueId: issue.id,
            ruleId: issue.ruleId,
            wcagCriterion: issue.wcagCriterion,
            wcagLevel: issue.wcagLevel,
            impact: issue.impact,
            title: `Fix skipped heading (<h${issue.evidence.headingLevel}> → <h${expected}>)`,
            description: `Preserves original visual size/style while correcting outline rank to <h${expected}>.`,
            rationale: "Restores sequential screen-reader document hierarchy without altering visual layout.",
            selector: issue.selector,
            beforeSnippet: `<h${issue.evidence.headingLevel}>${(issue.evidence.attrValue ?? "").slice(0, 40)}</h${issue.evidence.headingLevel}>`,
            afterSnippet: `<h${expected} data-af-heading="true">${(issue.evidence.attrValue ?? "").slice(0, 40)}</h${expected}>`,
            confidence: "high",
            needsHumanReview: false,
            source: "deterministic",
            iteration,
            enabled: true,
            op: { type: "repair_heading", selector: issue.selector, newTag: `h${expected}` },
          });
        }
        break;
      }

      case "landmark-main": {
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: "Wrap primary content in <main>",
          description: "Marks primary content region with role=\"main\" and id=\"main-content\".",
          rationale: "Allows instant landmark jumping past repeated headers and menus.",
          selector: "body",
          beforeSnippet: "<body>...content...</body>",
          afterSnippet: '<main id="main-content" role="main">...content...</main>',
          confidence: "high",
          needsHumanReview: false,
          source: "deterministic",
          iteration,
          enabled: true,
          op: { type: "wrap_main_landmark" },
        });
        break;
      }

      case "skip-link": {
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: 'Insert "Skip to main content" link',
          description: "Adds an accessible skip link visible on keyboard focus at the top of <body>.",
          rationale: "Saves keyboard and switch users from tabbing through top navigation every visit.",
          selector: "body",
          beforeSnippet: "<body>",
          afterSnippet: '<body><a href="#main-content" class="af-skip-link">Skip to main content</a>',
          confidence: "high",
          needsHumanReview: false,
          source: "deterministic",
          iteration,
          enabled: true,
          op: { type: "insert_skip_link", targetId: "main-content" },
        });
        break;
      }

      case "tabindex-positive": {
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: `Normalize tabindex="${issue.evidence.attrValue}" → "0"`,
          description: "Restores natural DOM reading order for keyboard Tab navigation.",
          rationale: "Eliminates confusing focus jumps across forms and toolbars.",
          selector: issue.selector,
          beforeSnippet: issue.elementSnippet,
          afterSnippet: issue.elementSnippet.replace(/tabindex=["']\d+["']/i, 'tabindex="0"'),
          confidence: "high",
          needsHumanReview: false,
          source: "deterministic",
          iteration,
          enabled: true,
          op: { type: "fix_tabindex", selector: issue.selector },
        });
        break;
      }

      case "div-click-handler": {
        const label = ai?.text || issue.evidence.attrValue || "Activate button";
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: `Make clickable <${issue.evidence.tagName}> keyboard accessible`,
          description: 'Adds role="button", tabindex="0", Enter/Space keyboard trigger, and aria-label.',
          rationale: "Unblocks keyboard-only, switch, and screen-reader users from submitting forms or picking options.",
          selector: issue.selector,
          beforeSnippet: issue.elementSnippet,
          afterSnippet: `<${issue.evidence.tagName} role="button" tabindex="0" aria-label="${label}" onkeydown="...">`,
          confidence: "high",
          needsHumanReview: false,
          source: ai ? "ai" : "deterministic",
          iteration,
          enabled: true,
          editableField: { label: "Control label", value: label, kind: "label" },
          op: { type: "upgrade_clickable", selector: issue.selector, label },
        });
        break;
      }

      case "table-headers": {
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: 'Promote table header row to <th scope="col">',
          description: "Converts first row cells from <td> into semantic <th scope=\"col\"> headers.",
          rationale: "Screen readers can now pair every billing/data cell with its column header.",
          selector: issue.selector,
          beforeSnippet: issue.elementSnippet,
          afterSnippet: '<tr><th scope="col">...</th>...</tr>',
          confidence: "high",
          needsHumanReview: false,
          source: "deterministic",
          iteration,
          enabled: true,
          op: { type: "promote_table_headers", selector: issue.selector },
        });
        break;
      }

      case "duplicate-id": {
        const oldId = issue.evidence.duplicateId ?? "dup";
        const newId = `${oldId}-${dedupeCounter++}`;
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: `Deduplicate ID "#${oldId}" → "#${newId}"`,
          description: "Assigns a globally unique ID so labels and ARIA relationships target the right element.",
          rationale: "Fixes silently misbound form labels and assistive tech references.",
          selector: issue.selector,
          beforeSnippet: issue.elementSnippet,
          afterSnippet: issue.elementSnippet.replace(`id="${oldId}"`, `id="${newId}"`),
          confidence: "high",
          needsHumanReview: false,
          source: "deterministic",
          iteration,
          enabled: true,
          op: { type: "dedupe_id", selector: issue.selector, oldId, newId },
        });
        break;
      }

      case "autoplay-media": {
        patches.push({
          id: patchId,
          issueId: issue.id,
          ruleId: issue.ruleId,
          wcagCriterion: issue.wcagCriterion,
          wcagLevel: issue.wcagLevel,
          impact: issue.impact,
          title: `Mute auto-playing <${issue.evidence.tagName}>`,
          description: "Adds muted attribute so audio does not talk over screen-reader speech.",
          rationale: "Preserves visitor control over sound while keeping media controls accessible.",
          selector: issue.selector,
          beforeSnippet: issue.elementSnippet,
          afterSnippet: `<${issue.evidence.tagName} muted controls ...>`,
          confidence: "high",
          needsHumanReview: false,
          source: "deterministic",
          iteration,
          enabled: true,
          op: { type: "mute_autoplay_media", selector: issue.selector },
        });
        break;
      }
    }
  }

  return patches;
}

function appendToInlineStyle(existing: string | undefined, decl: string): string {
  const base = (existing ?? "").trim();
  if (!base) return decl;
  const normalized = base.endsWith(";") ? base : `${base};`;
  return `${normalized} ${decl}`;
}

/**
 * Deterministically applies a single iteration batch of PatchItems to html.
 * Always runs element-targeted ops BEFORE structural wrappers so CSS selectors stay stable!
 */
function applyIterationBatch(html: string, enabled: PatchItem[]): string {
  if (enabled.length === 0) return html;
  const $ = cheerio.load(html);

  // Sync any user-edited editableField back into operation payload
  const effectiveOps: Array<{ patch: PatchItem; op: PatchOperation }> = enabled.map((p) => {
    const val = p.editableField?.value;
    if (val === undefined) return { patch: p, op: p.op };
    switch (p.op.type) {
      case "set_image_alt":
        return { patch: p, op: { ...p.op, alt: val, decorative: val === "" } };
      case "bind_form_label":
        return { patch: p, op: { ...p.op, labelText: val } };
      case "set_button_label":
        return { patch: p, op: { ...p.op, label: val } };
      case "clarify_link_text":
        return { patch: p, op: { ...p.op, label: val } };
      case "set_title":
        return { patch: p, op: { ...p.op, title: val } };
      case "insert_h1":
        return { patch: p, op: { ...p.op, title: val } };
      case "upgrade_clickable":
        return { patch: p, op: { ...p.op, label: val } };
      case "fix_inline_contrast":
        return { patch: p, op: { ...p.op, fg: val || p.op.fg } };
      case "fix_css_contrast":
        return { patch: p, op: { ...p.op, fg: val || p.op.fg } };
      default:
        return { patch: p, op: p.op };
    }
  });

  // Phase 1: Deduplicate IDs first (using structural selectors)
  for (const { op } of effectiveOps) {
    if (op.type === "dedupe_id") {
      try {
        const el = $(op.selector).first();
        if (el.length) el.attr("id", op.newId);
      } catch {
        // ignore invalid selector
      }
    }
  }

  const injectedStyles: string[] = [];
  const labelStyleNeeded = effectiveOps.some((e) => e.op.type === "bind_form_label");

  // Phase 2: Element-targeted attribute/content ops (no DOM parent shifts)
  for (const { op } of effectiveOps) {
    try {
      switch (op.type) {
        case "set_image_alt": {
          const el = $(op.selector).first();
          if (el.length) {
            el.attr("alt", op.alt);
            if (op.decorative) el.attr("role", "presentation");
          }
          break;
        }
        case "set_button_label": {
          const el = $(op.selector).first();
          if (el.length) el.attr("aria-label", op.label);
          break;
        }
        case "clarify_link_text": {
          const el = $(op.selector).first();
          if (el.length) {
            el.attr("aria-label", op.label);
            if (!el.text().trim()) el.text(op.label);
          }
          break;
        }
        case "fix_tabindex": {
          const el = $(op.selector).first();
          if (el.length) el.attr("tabindex", "0");
          break;
        }
        case "upgrade_clickable": {
          const el = $(op.selector).first();
          if (el.length) {
            el.attr("role", "button");
            el.attr("tabindex", "0");
            el.attr("aria-label", op.label);
            const onclick = el.attr("onclick") ?? "";
            if (onclick && !el.attr("onkeydown")) {
              el.attr(
                "onkeydown",
                `if(event.key==='Enter'||event.key===' '){event.preventDefault();${onclick}}`
              );
            }
          }
          break;
        }
        case "promote_table_headers": {
          const table = $(op.selector).first();
          const firstRow = table.find("tr").first();
          if (firstRow.length) {
            firstRow.find("td").each((_, td) => {
              const inner = $(td).html() ?? "";
              const cls = $(td).attr("class");
              const style = $(td).attr("style");
              const attrs = `${cls ? ` class="${cls}"` : ""}${style ? ` style="${style}"` : ""}`;
              $(td).replaceWith(`<th scope="col"${attrs}>${inner}</th>`);
            });
          }
          break;
        }
        case "mute_autoplay_media": {
          const el = $(op.selector).first();
          if (el.length) el.attr("muted", "muted");
          break;
        }
        case "fix_css_contrast": {
          const suffix = op.important ? " !important" : "";
          injectedStyles.push(`${op.cssSelector} { color: ${op.fg}${suffix}; }`);
          break;
        }
        case "fix_inline_contrast": {
          const el = $(op.selector).first();
          if (el.length) {
            const suffix = op.important ? " !important" : "";
            el.attr("style", appendToInlineStyle(el.attr("style"), `color: ${op.fg}${suffix}`));
          }
          break;
        }
        default:
          break;
      }
    } catch {
      // safe skip if selector vanished across user edits
    }
  }

  // Phase 3: Bind form labels (resolve targets FIRST before inserting wrapper labels)
  const labelTargets: Array<{ el: ReturnType<typeof $>; labelText: string; generatedId: string }> = [];
  for (const { op } of effectiveOps) {
    if (op.type !== "bind_form_label") continue;
    try {
      const el = $(op.selector).first();
      if (el.length) {
        labelTargets.push({ el, labelText: op.labelText, generatedId: op.generatedId });
      }
    } catch {
      // ignore
    }
  }
  for (const t of labelTargets) {
    let existingId = t.el.attr("id")?.trim();
    if (!existingId) {
      existingId = t.generatedId;
      t.el.attr("id", existingId);
    }
    const safeLabel = t.labelText.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    t.el.before(`<label class="af-generated-label" for="${existingId}">${safeLabel}</label>`);
  }

  // Phase 4: Heading tag rewrites (resolve targets FIRST to preserve nth-of-type stability!)
  const headingTargets: Array<{ el: ReturnType<typeof $>; newTag: string }> = [];
  for (const { op } of effectiveOps) {
    if (op.type !== "repair_heading") continue;
    try {
      const el = $(op.selector).first();
      if (el.length) headingTargets.push({ el, newTag: op.newTag });
    } catch {
      // ignore
    }
  }
  for (const h of headingTargets) {
    const attrs = h.el.attr() ?? {};
    const attrStr = Object.entries(attrs)
      .map(([k, v]) => ` ${k}="${String(v).replace(/"/g, "&quot;")}"`)
      .join("");
    const inner = h.el.html() ?? "";
    h.el.replaceWith(`<${h.newTag}${attrStr} data-af-heading="true">${inner}</${h.newTag}>`);
  }

  // Phase 5: Document-level and structural ops
  for (const { op } of effectiveOps) {
    switch (op.type) {
      case "set_html_lang": {
        $("html").attr("lang", op.lang);
        break;
      }
      case "set_title": {
        if ($("head").length === 0) $("html").prepend("<head></head>");
        if ($("head title").length > 0) $("head title").first().text(op.title);
        else $("head").prepend(`<title>${op.title.replace(/</g, "&lt;")}</title>`);
        break;
      }
      case "fix_viewport": {
        const vp = $('meta[name="viewport"]').first();
        if (vp.length) {
          vp.attr("content", "width=device-width, initial-scale=1.0");
        } else {
          $("head").append('<meta name="viewport" content="width=device-width, initial-scale=1.0">');
        }
        break;
      }
      case "restore_focus_outline": {
        injectedStyles.push(
          "a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, [tabindex]:focus-visible, [role='button']:focus-visible { outline: 3px solid #1d4ed8 !important; outline-offset: 2px !important; border-radius: 3px; }"
        );
        break;
      }
      case "insert_h1": {
        const safe = op.title.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const bannerTitle = $(".banner-title, .brand").first();
        if (bannerTitle.length) {
          const inner = bannerTitle.html() ?? safe;
          const cls = bannerTitle.attr("class") ?? "";
          const style = bannerTitle.attr("style") ?? "";
          bannerTitle.replaceWith(
            `<h1 class="${cls}" style="margin:0;${style}">${inner}</h1>`
          );
        } else {
          $("body").prepend(
            `<h1 class="af-main-h1" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;">${safe}</h1>`
          );
        }
        break;
      }
      case "wrap_main_landmark": {
        if ($("main, [role='main']").length === 0) {
          const children = $("body").children().not("script, style, .af-skip-link");
          if (children.length > 0) {
            const firstHeaderLike = children
              .filter(".topbar, .banner, .head, header")
              .first();
            if (firstHeaderLike.length && children.length > 1) {
              const afterHeader = children.not(firstHeaderLike);
              const wrapped = afterHeader.toArray().map((el) => $.html(el)).join("\n");
              afterHeader.remove();
              firstHeaderLike.after(`<main id="main-content" role="main">\n${wrapped}\n</main>`);
            } else {
              const bodyInner = $("body").html() ?? "";
              $("body").html(`<main id="main-content" role="main">\n${bodyInner}\n</main>`);
            }
          }
        }
        break;
      }
      case "insert_skip_link": {
        if ($("a.af-skip-link").length === 0) {
          $("body").prepend(
            `<a href="#${op.targetId}" class="af-skip-link">Skip to main content</a>`
          );
          injectedStyles.push(
            ".af-skip-link { position: absolute; left: -9999px; top: 8px; background: #111827; color: #ffffff; padding: 10px 14px; border-radius: 6px; font-weight: 600; font-size: 13px; text-decoration: none; z-index: 9999; } .af-skip-link:focus { left: 8px; outline: 3px solid #facc15 !important; }"
          );
        }
        break;
      }
      default:
        break;
    }
  }

  if (labelStyleNeeded) {
    injectedStyles.push(
      ".af-generated-label { display: block; font-size: 12px; font-weight: 600; color: #1e293b; margin-bottom: 4px; }"
    );
  }

  if (injectedStyles.length > 0) {
    if ($("head").length === 0) $("html").prepend("<head></head>");
    $("head").append(
      `\n  <style id="accessfix-remediations">\n    ${injectedStyles.join("\n    ")}\n  </style>\n`
    );
  }

  const out = $.html();
  return /<!doctype/i.test(out) ? out : `<!DOCTYPE html>\n${out}`;
}

/**
 * Replays enabled patches grouped by their discovery iteration so Pass 2/3
 * self-correction selectors always match the exact DOM state they audited.
 */
export function applyPatchesToHtml(originalHtml: string, patches: PatchItem[]): string {
  const enabled = patches.filter((p) => p.enabled);
  if (enabled.length === 0) return originalHtml;

  const iterations = [...new Set(enabled.map((p) => p.iteration ?? 1))].sort((a, b) => a - b);
  let current = originalHtml;
  for (const iter of iterations) {
    const batch = enabled.filter((p) => (p.iteration ?? 1) === iter);
    current = applyIterationBatch(current, batch);
  }
  return current;
}
