import * as cheerio from "cheerio";
import type { AnyNode, Element } from "domhandler";
import {
  compositeOver,
  contrastRatio,
  extractBackgroundFromCssValue,
  parseColor,
  toHex,
  type RgbaColor,
} from "./color";
import type { AuditReport, DisabilityGroup, RuleId, WcagImpact, WcagIssue } from "./types";

interface CssRule {
  selector: string;
  specificity: number;
  order: number;
  declarations: Record<string, { value: string; important: boolean }>;
}

const VAGUE_LINK_TEXTS = new Set([
  "click here",
  "here",
  "read more",
  "more",
  "learn more",
  "see more",
  "view more",
  "details",
  "link",
  "this link",
  "go",
  "info",
]);

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function calcSpecificity(selector: string): number {
  const clean = selector
    .replace(/:not\(([^)]*)\)/g, " $1 ")
    .replace(/::[a-z-]+/gi, " ");
  const ids = (clean.match(/#[a-zA-Z0-9_-]+/g) ?? []).length;
  const classes = (clean.match(/\.[a-zA-Z0-9_-]+/g) ?? []).length;
  const attrs = (clean.match(/\[[^\]]+\]/g) ?? []).length;
  const pseudos = (clean.match(/:[a-zA-Z-]+/g) ?? []).length;
  const tags = (
    clean
      .replace(/#[a-zA-Z0-9_-]+/g, " ")
      .replace(/\.[a-zA-Z0-9_-]+/g, " ")
      .replace(/\[[^\]]+\]/g, " ")
      .replace(/:[a-zA-Z-]+/g, " ")
      .match(/\b[a-zA-Z][a-zA-Z0-9-]*\b/g) ?? []
  ).length;
  return ids * 100 + (classes + attrs + pseudos) * 10 + tags;
}

function parseDeclarations(block: string): Record<string, { value: string; important: boolean }> {
  const out: Record<string, { value: string; important: boolean }> = {};
  const parts = block.split(";");
  for (const part of parts) {
    const colon = part.indexOf(":");
    if (colon <= 0) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    let val = part.slice(colon + 1).trim();
    if (!prop || !val) continue;
    const important = /!important\s*$/i.test(val);
    val = val.replace(/!important\s*$/i, "").trim();
    out[prop] = { value: val, important };
  }
  return out;
}

export function parseCssRules(cssText: string): CssRule[] {
  const cleaned = stripCssComments(cssText);
  const rules: CssRule[] = [];
  let order = 0;

  // Extract flat rules while skipping @keyframes blocks
  const stripped = cleaned.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/gi, "");
  const ruleRegex = /([^{}@]+)\{([^{}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = ruleRegex.exec(stripped)) !== null) {
    const rawSelectors = match[1].trim();
    const rawBody = match[2].trim();
    if (!rawSelectors || !rawBody || rawSelectors.startsWith("@")) continue;
    const declarations = parseDeclarations(rawBody);
    if (Object.keys(declarations).length === 0) continue;
    for (const sel of rawSelectors.split(",")) {
      const s = sel.trim();
      if (!s) continue;
      rules.push({
        selector: s,
        specificity: calcSpecificity(s),
        order: order++,
        declarations,
      });
    }
  }
  return rules;
}

function isInteractivePseudo(selector: string): boolean {
  return /:(hover|focus|focus-visible|focus-within|active|visited|placeholder|before|after)\b/i.test(
    selector
  );
}

function isTagOnly(el: Element, $: cheerio.CheerioAPI): string {
  const tag = el.tagName?.toLowerCase() ?? "div";
  const parent = el.parent;
  if (!parent || parent.type !== "tag") return tag;
  const siblings = $(parent).children(tag);
  if (siblings.length <= 1) return tag;
  const idx = siblings.index(el) + 1;
  return `${tag}:nth-of-type(${idx})`;
}

export function buildUniqueSelector($: cheerio.CheerioAPI, el: Element): string {
  const id = $(el).attr("id")?.trim();
  if (id && /^[a-zA-Z][\w-]*$/.test(id)) {
    try {
      if ($(`#${id}`).length === 1) {
        return `#${id}`;
      }
    } catch {
      // fall through
    }
  }

  const parts: string[] = [];
  let cur: Element | null = el;
  let depth = 0;
  while (cur && cur.type === "tag" && depth < 6) {
    const tag = cur.tagName.toLowerCase();
    if (tag === "html" || tag === "body") {
      parts.unshift(tag);
      break;
    }
    const curId = $(cur).attr("id")?.trim();
    if (curId && /^[a-zA-Z][\w-]*$/.test(curId) && $(`#${curId}`).length === 1) {
      parts.unshift(`#${curId}`);
      break;
    }
    parts.unshift(isTagOnly(cur, $));
    cur = cur.parent && cur.parent.type === "tag" ? (cur.parent as Element) : null;
    depth++;
  }
  return parts.join(" > ");
}

function formatSnippet($: cheerio.CheerioAPI, el: Element, max = 180): string {
  const html = ($.html(el) ?? "").replace(/\s+/g, " ").trim();
  return html.length > max ? `${html.slice(0, max)}...` : html;
}

function parseFontSizePx(raw?: string): number {
  if (!raw) return 16;
  const v = raw.trim().toLowerCase();
  const px = v.match(/^([\d.]+)px$/);
  if (px) return parseFloat(px[1]);
  const rem = v.match(/^([\d.]+)r?em$/);
  if (rem) return parseFloat(rem[1]) * 16;
  const pt = v.match(/^([\d.]+)pt$/);
  if (pt) return parseFloat(pt[1]) * 1.333;
  return 16;
}

function isBoldWeight(raw?: string): boolean {
  if (!raw) return false;
  const v = raw.trim().toLowerCase();
  if (v === "bold" || v === "bolder") return true;
  const n = parseInt(v, 10);
  return !Number.isNaN(n) && n >= 700;
}

function getComputedProp(
  $: cheerio.CheerioAPI,
  el: Element,
  rules: CssRule[],
  prop: string
): { value: string; sourceSelector?: string; isInline: boolean; important: boolean } | null {
  let winner: {
    value: string;
    score: number;
    order: number;
    sourceSelector?: string;
    isInline: boolean;
    important: boolean;
  } | null = null;

  for (const rule of rules) {
    if (isInteractivePseudo(rule.selector)) continue;
    const decl = rule.declarations[prop];
    if (!decl) continue;
    let matches = false;
    try {
      matches = $(el).is(rule.selector);
    } catch {
      matches = false;
    }
    if (!matches) continue;
    const score = rule.specificity + (decl.important ? 100000 : 0);
    if (
      !winner ||
      score > winner.score ||
      (score === winner.score && rule.order >= winner.order)
    ) {
      winner = {
        value: decl.value,
        score,
        order: rule.order,
        sourceSelector: rule.selector,
        isInline: false,
        important: decl.important,
      };
    }
  }

  const inlineStyle = $(el).attr("style");
  if (inlineStyle) {
    const decls = parseDeclarations(inlineStyle);
    const decl = decls[prop];
    if (decl) {
      const score = 10000 + (decl.important ? 100000 : 0);
      if (!winner || score >= winner.score) {
        winner = {
          value: decl.value,
          score,
          order: 999999,
          sourceSelector: undefined,
          isInline: true,
          important: decl.important,
        };
      }
    }
  }

  if (!winner) return null;
  return {
    value: winner.value,
    sourceSelector: winner.sourceSelector,
    isInline: winner.isInline,
    important: winner.important,
  };
}

function getEffectiveBackground($: cheerio.CheerioAPI, el: Element, rules: CssRule[]): RgbaColor {
  const stack: RgbaColor[] = [];
  let cur: Element | null = el;
  while (cur && cur.type === "tag") {
    const bgColorDecl = getComputedProp($, cur, rules, "background-color");
    const bgShortDecl = bgColorDecl ?? getComputedProp($, cur, rules, "background");
    if (bgShortDecl) {
      const parsed = extractBackgroundFromCssValue(bgShortDecl.value);
      if (parsed && parsed.a > 0) {
        stack.push(parsed);
        if (parsed.a >= 0.99) break;
      }
    }
    cur = cur.parent && cur.parent.type === "tag" ? (cur.parent as Element) : null;
  }

  // Default browser canvas is white
  let composite: RgbaColor = { r: 255, g: 255, b: 255, a: 1 };
  for (let i = stack.length - 1; i >= 0; i--) {
    composite = compositeOver(stack[i], composite);
  }
  return composite;
}

function getInheritedProp(
  $: cheerio.CheerioAPI,
  el: Element,
  rules: CssRule[],
  prop: string
): { value: string; sourceSelector?: string; isInline: boolean; important: boolean } | null {
  let cur: Element | null = el;
  while (cur && cur.type === "tag") {
    const found = getComputedProp($, cur, rules, prop);
    if (found && found.value !== "inherit") return found;
    cur = cur.parent && cur.parent.type === "tag" ? (cur.parent as Element) : null;
  }
  return null;
}

function hasDirectText(el: Element): string {
  let text = "";
  for (const child of el.children as AnyNode[]) {
    if (child.type === "text" && child.data) {
      text += child.data;
    }
  }
  return text.replace(/\s+/g, " ").trim();
}

function isFilenameLike(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/^(img|dsc|pxl|screenshot|image|photo|pic|banner)[_-]?\d*/i.test(trimmed) && trimmed.length < 40) {
    return /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(trimmed) || /[_-]\d{2,}/.test(trimmed) || /^(image|photo|picture|untitled)$/i.test(trimmed);
  }
  return /\.(png|jpe?g|webp|gif|svg)$/i.test(trimmed) && !trimmed.includes(" ");
}

function computeScore(issues: WcagIssue[]): { score: number; grade: AuditReport["grade"] } {
  const weight: Record<WcagImpact, number> = {
    critical: 9.5,
    serious: 5.5,
    moderate: 3,
  };
  let penalty = 0;
  for (const i of issues) {
    penalty += weight[i.impact];
  }
  const score = Math.max(0, Math.min(100, Math.round(100 * Math.exp(-penalty / 130))));
  let grade: AuditReport["grade"] = "F";
  if (score >= 95) grade = "A+";
  else if (score >= 88) grade = "A";
  else if (score >= 76) grade = "B";
  else if (score >= 60) grade = "C";
  else if (score >= 42) grade = "D";
  return { score, grade };
}

function buildContextHint($: cheerio.CheerioAPI, el: Element): string {
  const parts: string[] = [];
  const dataFile = $(el).attr("data-filename");
  if (dataFile) parts.push(`filename: ${dataFile}`);
  const title = $(el).attr("title");
  if (title) parts.push(`title: ${title}`);
  const aria = $(el).attr("aria-label");
  if (aria) parts.push(`aria: ${aria}`);
  const name = $(el).attr("name");
  if (name) parts.push(`name: ${name}`);
  const placeholder = $(el).attr("placeholder");
  if (placeholder) parts.push(`placeholder: ${placeholder}`);
  const parentHeading = $(el).closest("section, .card, .panel, .intro, .hero, form, div").find("h1, h2, h3, h4").first().text().replace(/\s+/g, " ").trim();
  if (parentHeading) parts.push(`heading: ${parentHeading.slice(0, 80)}`);
  const parentText = $(el).parent().text().replace(/\s+/g, " ").trim();
  if (parentText) parts.push(`surrounding: ${parentText.slice(0, 120)}`);
  return parts.join(" | ");
}

export function runWcagAudit(html: string): AuditReport {
  const $ = cheerio.load(html);
  const issues: WcagIssue[] = [];
  let issueSeq = 1;
  let checksEvaluated = 0;
  let checksPassed = 0;

  const pushIssue = (
    ruleId: RuleId,
    wcagCriterion: string,
    wcagLevel: "A" | "AA",
    wcagUrl: string,
    impact: WcagImpact,
    disabilityGroups: DisabilityGroup[],
    title: string,
    description: string,
    selector: string,
    elementSnippet: string,
    evidence: WcagIssue["evidence"] = {}
  ) => {
    issues.push({
      id: `${ruleId}-${issueSeq++}`,
      ruleId,
      wcagCriterion,
      wcagLevel,
      wcagUrl,
      impact,
      disabilityGroups,
      title,
      description,
      selector,
      elementSnippet,
      evidence,
    });
  };

  // Parse all <style> tags
  let allCss = "";
  $("style").each((_, el) => {
    allCss += `\n${$(el).html() ?? ""}`;
  });
  const cssRules = parseCssRules(allCss);

  // 1. html-has-lang (3.1.1 A)
  checksEvaluated++;
  const lang = $("html").attr("lang")?.trim();
  const hasLang = Boolean(lang && /^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(lang));
  if (hasLang) {
    checksPassed++;
  } else {
    pushIssue(
      "html-has-lang",
      "3.1.1 Language of Page",
      "A",
      "https://www.w3.org/WAI/WCAG21/Understanding/language-of-page.html",
      "serious",
      ["screen-reader"],
      "Missing HTML lang attribute",
      "Screen readers cannot choose the right pronunciation voice without lang=\"en\" (or the page's language) on <html>.",
      "html",
      `<html${lang ? ` lang="${lang}"` : ""}>`
    );
  }

  // 2. document-title (2.4.2 A)
  checksEvaluated++;
  const titleText = $("head title").first().text().replace(/\s+/g, " ").trim();
  const hasTitle = titleText.length >= 2;
  if (hasTitle) {
    checksPassed++;
  } else {
    pushIssue(
      "document-title",
      "2.4.2 Page Titled",
      "A",
      "https://www.w3.org/WAI/WCAG21/Understanding/page-titled.html",
      "serious",
      ["screen-reader", "cognitive-mobile"],
      "Missing or empty page <title>",
      "Browser tabs, bookmarks, and screen-reader announcements have no label for what this page is about.",
      "head",
      "<title></title>",
      {
        contextHint: $("h1").first().text().trim() || $(".brand, .banner-title").first().text().trim(),
      }
    );
  }

  // 3. meta-viewport-zoom (1.4.4 AA)
  checksEvaluated++;
  let zoomAllowed = true;
  const vpEl = $('meta[name="viewport"]').first();
  if (vpEl.length > 0) {
    const content = (vpEl.attr("content") ?? "").toLowerCase();
    const disablesZoom = /user-scalable\s*=\s*(no|0)\b/.test(content);
    const maxScaleMatch = content.match(/maximum-scale\s*=\s*([\d.]+)/);
    const locksScale = maxScaleMatch ? parseFloat(maxScaleMatch[1]) < 2 : false;
    if (disablesZoom || locksScale) {
      zoomAllowed = false;
      pushIssue(
        "meta-viewport-zoom",
        "1.4.4 Resize Text",
        "AA",
        "https://www.w3.org/WAI/WCAG21/Understanding/resize-text.html",
        "critical",
        ["low-vision", "cognitive-mobile"],
        "Pinch-to-zoom disabled in viewport meta",
        "Low-vision mobile users cannot magnify text because the viewport meta locks scaling.",
        'meta[name="viewport"]',
        formatSnippet($, vpEl[0]),
        { attrName: "content", attrValue: vpEl.attr("content") }
      );
    } else {
      checksPassed++;
    }
  } else {
    checksPassed++;
  }

  // 4. focus-outline-removed (2.4.7 AA)
  checksEvaluated++;
  const badFocusRule = cssRules.find((r) => {
    if (!/:focus\b/i.test(r.selector) || /:focus-visible/i.test(r.selector)) return false;
    const outline = r.declarations["outline"]?.value.toLowerCase();
    const boxShadow = r.declarations["box-shadow"]?.value.toLowerCase();
    return (
      (outline === "none" || outline === "0" || outline === "0px") &&
      (!boxShadow || boxShadow === "none")
    );
  });
  const hasFocusVisibleFix = cssRules.some(
    (r) =>
      /:focus-visible/i.test(r.selector) &&
      r.declarations["outline"] &&
      r.declarations["outline"].value !== "none" &&
      r.declarations["outline"].value !== "0"
  );
  if (badFocusRule && !hasFocusVisibleFix) {
    pushIssue(
      "focus-outline-removed",
      "2.4.7 Focus Visible",
      "AA",
      "https://www.w3.org/WAI/WCAG21/Understanding/focus-visible.html",
      "serious",
      ["keyboard-motor", "low-vision"],
      "Keyboard focus outline suppressed",
      `Rule "${badFocusRule.selector}" removes focus outlines with no :focus-visible fallback, stranding keyboard users.`,
      "style",
      `${badFocusRule.selector} { outline: ${badFocusRule.declarations["outline"]?.value}; }`,
      { cssRuleSelector: badFocusRule.selector }
    );
  } else {
    checksPassed++;
  }

  // 5. duplicate-id (4.1.1 A)
  const idCounts = new Map<string, Element[]>();
  $("[id]").each((_, el) => {
    const id = $(el).attr("id")?.trim();
    if (!id) return;
    const list = idCounts.get(id) ?? [];
    list.push(el);
    idCounts.set(id, list);
  });
  for (const [dupId, els] of idCounts.entries()) {
    if (els.length > 1) {
      checksEvaluated++;
      for (let i = 1; i < els.length; i++) {
        pushIssue(
          "duplicate-id",
          "4.1.1 Parsing",
          "A",
          "https://www.w3.org/WAI/WCAG21/Understanding/parsing.html",
          "serious",
          ["screen-reader"],
          `Duplicate element ID "#${dupId}"`,
          "Multiple elements share the same ID, causing <label for> and ARIA references to bind to the wrong control.",
          buildUniqueSelector($, els[i]),
          formatSnippet($, els[i]),
          { duplicateId: dupId, tagName: els[i].tagName.toLowerCase() }
        );
      }
    }
  }

  // 6. image-alt (1.1.1 A)
  let imagesTotal = 0;
  let imagesWithAlt = 0;
  $("img").each((_, el) => {
    imagesTotal++;
    checksEvaluated++;
    const alt = $(el).attr("alt");
    const role = $(el).attr("role");
    const isDecorativeExplicit = role === "presentation" || role === "none" || alt === "";
    if (alt === undefined && !isDecorativeExplicit) {
      pushIssue(
        "image-alt",
        "1.1.1 Non-text Content",
        "A",
        "https://www.w3.org/WAI/WCAG21/Understanding/non-text-content.html",
        "critical",
        ["screen-reader"],
        "Image missing alt attribute",
        "Screen readers may announce raw file names or skip meaningful visual information entirely.",
        buildUniqueSelector($, el),
        formatSnippet($, el),
        {
          src: $(el).attr("src")?.slice(0, 80),
          contextHint: buildContextHint($, el),
          tagName: "img",
        }
      );
    } else if (alt !== undefined && alt.trim() !== "" && isFilenameLike(alt)) {
      pushIssue(
        "image-alt",
        "1.1.1 Non-text Content",
        "A",
        "https://www.w3.org/WAI/WCAG21/Understanding/non-text-content.html",
        "critical",
        ["screen-reader"],
        `Unhelpful filename used as alt text ("${alt}")`,
        "Camera or export filenames convey zero meaning to blind or low-vision visitors.",
        buildUniqueSelector($, el),
        formatSnippet($, el),
        {
          attrName: "alt",
          attrValue: alt,
          contextHint: buildContextHint($, el),
          tagName: "img",
        }
      );
    } else {
      imagesWithAlt++;
      checksPassed++;
    }
  });

  // 7. form-label (1.3.1 / 3.3.2 A)
  let inputsTotal = 0;
  let inputsLabeled = 0;
  $("input, select, textarea").each((_, el) => {
    const type = ($(el).attr("type") ?? "text").toLowerCase();
    if (["hidden", "submit", "button", "reset", "image"].includes(type)) return;
    inputsTotal++;
    checksEvaluated++;
    const id = $(el).attr("id")?.trim();
    const hasForLabel = Boolean(id && $(`label[for="${id}"]`).length > 0);
    const hasWrappingLabel = $(el).parents("label").length > 0;
    const hasAriaLabel = Boolean($(el).attr("aria-label")?.trim());
    const hasAriaLabelledBy = Boolean($(el).attr("aria-labelledby")?.trim());
    if (hasForLabel || hasWrappingLabel || hasAriaLabel || hasAriaLabelledBy) {
      inputsLabeled++;
      checksPassed++;
    } else {
      const placeholder = $(el).attr("placeholder")?.trim();
      const name = $(el).attr("name")?.trim();
      pushIssue(
        "form-label",
        "1.3.1 / 3.3.2 Labels or Instructions",
        "A",
        "https://www.w3.org/WAI/WCAG21/Understanding/labels-or-instructions.html",
        "critical",
        ["screen-reader", "cognitive-mobile"],
        `Unlabeled ${el.tagName.toLowerCase()} control${placeholder ? ` ("${placeholder}")` : ""}`,
        "Placeholder text disappears as soon as a user types and is not a reliable accessible label.",
        buildUniqueSelector($, el),
        formatSnippet($, el),
        {
          placeholder,
          attrName: name,
          contextHint: buildContextHint($, el),
          tagName: el.tagName.toLowerCase(),
        }
      );
    }
  });

  // 8. button-name (4.1.2 A)
  $("button").each((_, el) => {
    checksEvaluated++;
    const text = $(el).text().replace(/\s+/g, " ").trim();
    const ariaLabel = $(el).attr("aria-label")?.trim();
    const ariaLabelledBy = $(el).attr("aria-labelledby")?.trim();
    const imgAlt = $(el).find("img[alt]").attr("alt")?.trim();
    const hasAccessibleName = Boolean(text || ariaLabel || ariaLabelledBy || imgAlt);
    if (hasAccessibleName) {
      checksPassed++;
    } else {
      pushIssue(
        "button-name",
        "4.1.2 Name, Role, Value",
        "A",
        "https://www.w3.org/WAI/WCAG21/Understanding/name-role-value.html",
        "critical",
        ["screen-reader", "keyboard-motor"],
        "Icon or empty button lacks accessible name",
        "Assistive technology announces only \"button\" without explaining what clicking it does.",
        buildUniqueSelector($, el),
        formatSnippet($, el),
        {
          contextHint: buildContextHint($, el),
          attrValue: $(el).attr("title") ?? "",
          tagName: "button",
        }
      );
    }
  });

  // 9. link-name-ambiguous (2.4.4 A)
  $("a[href]").each((_, el) => {
    if ($(el).hasClass("af-skip-link")) return;
    checksEvaluated++;
    const text = $(el).text().replace(/\s+/g, " ").trim();
    const ariaLabel = $(el).attr("aria-label")?.trim();
    const effective = (ariaLabel || text).toLowerCase();
    const href = $(el).attr("href") ?? "";
    if (!effective || VAGUE_LINK_TEXTS.has(effective)) {
      pushIssue(
        "link-name-ambiguous",
        "2.4.4 Link Purpose (In Context)",
        "A",
        "https://www.w3.org/WAI/WCAG21/Understanding/link-purpose-in-context.html",
        "serious",
        ["screen-reader", "cognitive-mobile"],
        effective ? `Vague link text ("${text}")` : "Empty link with no text",
        "Screen-reader users navigating a list of links hear only generic text without knowing the destination.",
        buildUniqueSelector($, el),
        formatSnippet($, el),
        {
          href,
          attrValue: text,
          contextHint: buildContextHint($, el),
          tagName: "a",
        }
      );
    } else {
      checksPassed++;
    }
  });

  // 10. div-click-handler (2.1.1 A)
  $("div[onclick], span[onclick]").each((_, el) => {
    const role = $(el).attr("role");
    const tabindex = $(el).attr("tabindex");
    checksEvaluated++;
    if (role === "button" && tabindex !== undefined) {
      checksPassed++;
      return;
    }
    const text = $(el).text().replace(/\s+/g, " ").trim();
    pushIssue(
      "div-click-handler",
      "2.1.1 Keyboard",
      "A",
      "https://www.w3.org/WAI/WCAG21/Understanding/keyboard.html",
      "critical",
      ["keyboard-motor", "screen-reader"],
      `Non-semantic <${el.tagName}> used as clickable button`,
      `Clickable <${el.tagName}> "${text.slice(0, 40)}" cannot be focused via Tab or triggered with Enter/Space.`,
      buildUniqueSelector($, el),
      formatSnippet($, el),
      { tagName: el.tagName.toLowerCase(), attrValue: text }
    );
  });

  // 11. tabindex-positive (2.4.3 A)
  $("[tabindex]").each((_, el) => {
    const val = parseInt($(el).attr("tabindex") ?? "0", 10);
    if (!Number.isNaN(val) && val > 0) {
      checksEvaluated++;
      pushIssue(
        "tabindex-positive",
        "2.4.3 Focus Order",
        "A",
        "https://www.w3.org/WAI/WCAG21/Understanding/focus-order.html",
        "serious",
        ["keyboard-motor"],
        `Positive tabindex="${val}" hijacks tab order`,
        "Positive tabindex forces erratic keyboard focus jumps before normal document controls.",
        buildUniqueSelector($, el),
        formatSnippet($, el),
        { attrName: "tabindex", attrValue: String(val) }
      );
    }
  });

  // 12. heading-order (1.3.1 A)
  const headings = $("h1, h2, h3, h4, h5, h6").toArray();
  const headingsTotal = headings.length;
  checksEvaluated++;
  if (headingsTotal > 0 && $("h1").length === 0) {
    pushIssue(
      "heading-order",
      "1.3.1 Info and Relationships",
      "A",
      "https://www.w3.org/WAI/WCAG21/Understanding/info-and-relationships.html",
      "moderate",
      ["screen-reader", "cognitive-mobile"],
      "Page lacks an <h1> main heading",
      "Screen-reader users jump straight to <h1> to orient themselves on a new page.",
      "body",
      formatSnippet($, headings[0]),
      { headingLevel: 0, expectedLevel: 1, contextHint: $(headings[0]).text().trim() }
    );
  } else {
    checksPassed++;
  }
  let prevLevel = $("h1").length > 0 ? 1 : 0;
  for (const h of headings) {
    const level = parseInt(h.tagName.slice(1), 10);
    if (prevLevel > 0 && level > prevLevel + 1) {
      checksEvaluated++;
      pushIssue(
        "heading-order",
        "1.3.1 Info and Relationships",
        "A",
        "https://www.w3.org/WAI/WCAG21/Understanding/info-and-relationships.html",
        "moderate",
        ["screen-reader"],
        `Heading level skipped (<h${prevLevel}> → <h${level}>)`,
        "Jumping heading levels breaks the logical outline used by screen-reader navigation.",
        buildUniqueSelector($, h),
        formatSnippet($, h),
        { headingLevel: level, expectedLevel: prevLevel + 1, attrValue: $(h).text().trim() }
      );
    } else {
      checksPassed++;
    }
    prevLevel = level;
  }

  // 13. landmark-main (1.3.1 A)
  checksEvaluated++;
  const hasMain = $("main, [role='main']").length > 0;
  if (hasMain) {
    checksPassed++;
  } else {
    pushIssue(
      "landmark-main",
      "1.3.1 Info and Relationships",
      "A",
      "https://www.w3.org/WAI/WCAG21/Understanding/info-and-relationships.html",
      "moderate",
      ["screen-reader", "keyboard-motor"],
      "Missing <main> landmark region",
      "Without a <main> region, screen-reader users cannot jump past repeated navigation headers.",
      "body",
      "<body>...</body>"
    );
  }

  // 14. skip-link (2.4.1 A)
  checksEvaluated++;
  const firstAnchorHref = $("body a[href^='#']").first().attr("href") ?? "";
  const firstAnchorText = $("body a[href^='#']").first().text().toLowerCase();
  const hasSkipLink =
    Boolean(firstAnchorHref.length > 1 && firstAnchorText.includes("skip")) ||
    $("a.af-skip-link").length > 0;
  if (hasSkipLink) {
    checksPassed++;
  } else {
    pushIssue(
      "skip-link",
      "2.4.1 Bypass Blocks",
      "A",
      "https://www.w3.org/WAI/WCAG21/Understanding/bypass-blocks.html",
      "moderate",
      ["keyboard-motor", "screen-reader"],
      "Missing \"Skip to main content\" link",
      "Keyboard-only users must Tab through every top navigation link on every page visit.",
      "body",
      "<body>"
    );
  }

  // 15. table-headers (1.3.1 A)
  $("table").each((_, el) => {
    const rows = $(el).find("tr");
    if (rows.length < 2) return;
    checksEvaluated++;
    const ths = $(el).find("th");
    if (ths.length === 0) {
      pushIssue(
        "table-headers",
        "1.3.1 Info and Relationships",
        "A",
        "https://www.w3.org/WAI/WCAG21/Understanding/info-and-relationships.html",
        "serious",
        ["screen-reader"],
        "Data table missing <th> header cells",
        "Screen readers cannot announce column names as users move across data cells.",
        buildUniqueSelector($, el),
        formatSnippet($, rows.first()[0]),
        { tagName: "table" }
      );
    } else {
      checksPassed++;
    }
  });

  // 16. autoplay-media (1.4.2 A)
  $("audio[autoplay], video[autoplay]").each((_, el) => {
    checksEvaluated++;
    if ($(el).attr("muted") !== undefined) {
      checksPassed++;
    } else {
      pushIssue(
        "autoplay-media",
        "1.4.2 Audio Control",
        "A",
        "https://www.w3.org/WAI/WCAG21/Understanding/audio-control.html",
        "moderate",
        ["screen-reader", "cognitive-mobile"],
        `Auto-playing <${el.tagName}> without muted attribute`,
        "Unexpected audio drowns out screen-reader speech, making the page unusable.",
        buildUniqueSelector($, el),
        formatSnippet($, el),
        { tagName: el.tagName.toLowerCase() }
      );
    }
  });

  // 17. color-contrast (1.4.3 AA)
  let contrastChecks = 0;
  let contrastFailures = 0;
  const seenContrastSelectors = new Set<string>();
  const textCandidates = $(
    "h1, h2, h3, h4, h5, h6, p, a, button, span, label, td, th, li, div"
  ).toArray();

  for (const el of textCandidates) {
    const tag = el.tagName.toLowerCase();
    if (["script", "style", "svg", "path"].includes(tag)) continue;
    const directText = hasDirectText(el);
    if (!directText || directText.length < 2) continue;

    // Skip elements intentionally visually hidden
    const cls = $(el).attr("class") ?? "";
    if (cls.includes("af-skip-link") || cls.includes("sr-only")) continue;

    const colorDecl = getInheritedProp($, el, cssRules, "color");
    if (!colorDecl) continue;
    const fg = parseColor(colorDecl.value);
    if (!fg) continue;
    const bg = getEffectiveBackground($, el, cssRules);

    const fontSizeDecl = getInheritedProp($, el, cssRules, "font-size");
    const fontSizePx = parseFontSizePx(fontSizeDecl?.value);
    const weightDecl = getInheritedProp($, el, cssRules, "font-weight");
    const isBold = isBoldWeight(weightDecl?.value) || /^h[1-6]$/.test(tag);
    const isLargeText = fontSizePx >= 24 || (fontSizePx >= 18.66 && isBold);
    const requiredRatio = isLargeText ? 3.0 : 4.5;

    contrastChecks++;
    checksEvaluated++;
    const ratio = contrastRatio(fg, bg);
    if (ratio < requiredRatio) {
      contrastFailures++;
      const selector = buildUniqueSelector($, el);
      const dedupeKey = colorDecl.sourceSelector
        ? `${colorDecl.sourceSelector}|${toHex(fg)}|${toHex(bg)}`
        : `${selector}|${toHex(fg)}|${toHex(bg)}`;
      if (seenContrastSelectors.has(dedupeKey)) continue;
      seenContrastSelectors.add(dedupeKey);

      const impact: WcagImpact = ratio < 2.8 ? "critical" : "serious";
      pushIssue(
        "color-contrast",
        "1.4.3 Contrast (Minimum)",
        "AA",
        "https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html",
        impact,
        ["low-vision"],
        `Low text contrast (${ratio.toFixed(2)}:1 vs ${requiredRatio.toFixed(1)}:1 required)`,
        `"${directText.slice(0, 42)}" renders ${toHex(fg)} on ${toHex(bg)}, falling below WCAG 2.1 AA minimum.`,
        selector,
        formatSnippet($, el),
        {
          fgColor: toHex(fg),
          bgColor: toHex(bg),
          contrastRatio: ratio,
          requiredRatio,
          fontSizePx,
          isBold,
          cssRuleSelector: colorDecl.isInline ? undefined : colorDecl.sourceSelector,
        }
      );
    } else {
      checksPassed++;
    }
  }

  const byImpact = { critical: 0, serious: 0, moderate: 0 };
  const byGroup: Record<DisabilityGroup, number> = {
    "screen-reader": 0,
    "low-vision": 0,
    "keyboard-motor": 0,
    "cognitive-mobile": 0,
  };
  for (const issue of issues) {
    byImpact[issue.impact]++;
    for (const g of issue.disabilityGroups) {
      byGroup[g]++;
    }
  }

  const { score, grade } = computeScore(issues);

  return {
    score,
    grade,
    totalIssues: issues.length,
    byImpact,
    byGroup,
    checksEvaluated,
    checksPassed,
    issues,
    summaryMetrics: {
      imagesTotal,
      imagesWithAlt,
      inputsTotal,
      inputsLabeled,
      contrastChecks,
      contrastFailures,
      headingsTotal,
      hasLang,
      hasTitle,
      hasMain,
      hasSkipLink,
      zoomAllowed,
    },
  };
}
