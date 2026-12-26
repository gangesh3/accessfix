export type WcagImpact = "critical" | "serious" | "moderate";

export type DisabilityGroup =
  | "screen-reader"
  | "low-vision"
  | "keyboard-motor"
  | "cognitive-mobile";

export type RuleId =
  | "html-has-lang"
  | "document-title"
  | "meta-viewport-zoom"
  | "color-contrast"
  | "image-alt"
  | "form-label"
  | "button-name"
  | "link-name-ambiguous"
  | "heading-order"
  | "landmark-main"
  | "skip-link"
  | "tabindex-positive"
  | "div-click-handler"
  | "table-headers"
  | "duplicate-id"
  | "autoplay-media"
  | "focus-outline-removed";

export interface WcagIssue {
  id: string;
  ruleId: RuleId;
  wcagCriterion: string;
  wcagLevel: "A" | "AA";
  wcagUrl: string;
  impact: WcagImpact;
  disabilityGroups: DisabilityGroup[];
  title: string;
  description: string;
  selector: string;
  elementSnippet: string;
  evidence: {
    fgColor?: string;
    bgColor?: string;
    contrastRatio?: number;
    requiredRatio?: number;
    fontSizePx?: number;
    isBold?: boolean;
    attrName?: string;
    attrValue?: string;
    contextHint?: string;
    tagName?: string;
    headingLevel?: number;
    expectedLevel?: number;
    duplicateId?: string;
    src?: string;
    placeholder?: string;
    href?: string;
    cssRuleSelector?: string;
  };
}

export interface AuditReport {
  score: number;
  grade: "A+" | "A" | "B" | "C" | "D" | "F";
  totalIssues: number;
  byImpact: {
    critical: number;
    serious: number;
    moderate: number;
  };
  byGroup: Record<DisabilityGroup, number>;
  checksEvaluated: number;
  checksPassed: number;
  issues: WcagIssue[];
  summaryMetrics: {
    imagesTotal: number;
    imagesWithAlt: number;
    inputsTotal: number;
    inputsLabeled: number;
    contrastChecks: number;
    contrastFailures: number;
    headingsTotal: number;
    hasLang: boolean;
    hasTitle: boolean;
    hasMain: boolean;
    hasSkipLink: boolean;
    zoomAllowed: boolean;
  };
}

export type PatchOperation =
  | { type: "set_html_lang"; lang: string }
  | { type: "set_title"; title: string }
  | { type: "fix_viewport" }
  | {
      type: "fix_inline_contrast";
      selector: string;
      fg: string;
      bg: string;
      important?: boolean;
    }
  | {
      type: "fix_css_contrast";
      cssSelector: string;
      fg: string;
      bg: string;
      important?: boolean;
      targetSelector?: string;
    }
  | { type: "set_image_alt"; selector: string; alt: string; decorative?: boolean }
  | {
      type: "bind_form_label";
      selector: string;
      labelText: string;
      generatedId: string;
    }
  | { type: "set_button_label"; selector: string; label: string }
  | { type: "clarify_link_text"; selector: string; label: string }
  | { type: "repair_heading"; selector: string; newTag: string }
  | { type: "insert_h1"; title: string }
  | { type: "wrap_main_landmark"; selector?: string }
  | { type: "insert_skip_link"; targetId: string }
  | { type: "fix_tabindex"; selector: string }
  | { type: "upgrade_clickable"; selector: string; label: string }
  | { type: "promote_table_headers"; selector: string }
  | { type: "dedupe_id"; selector: string; oldId: string; newId: string }
  | { type: "mute_autoplay_media"; selector: string }
  | { type: "restore_focus_outline" };

export interface PatchItem {
  id: string;
  issueId: string;
  ruleId: RuleId;
  wcagCriterion: string;
  wcagLevel: "A" | "AA";
  impact: WcagImpact;
  title: string;
  description: string;
  rationale: string;
  selector: string;
  beforeSnippet: string;
  afterSnippet: string;
  confidence: "high" | "medium";
  needsHumanReview: boolean;
  reviewNote?: string;
  source: "ai" | "deterministic";
  iteration: number;
  enabled: boolean;
  editableField?: {
    label: string;
    value: string;
    kind: "alt" | "label" | "title" | "color" | "text";
  };
  op: PatchOperation;
}

export interface TraceStep {
  id: string;
  iteration: number;
  phase:
    | "ingest"
    | "audit"
    | "plan"
    | "patch"
    | "verify"
    | "self-correct"
    | "simulate"
    | "review";
  toolName: string;
  title: string;
  status: "running" | "success" | "warning" | "retry";
  durationMs: number;
  summary: string;
  details?: Record<string, unknown>;
}

export interface ScreenReaderStep {
  index: number;
  role: string;
  announcement: string;
  severity: "good" | "warn" | "bad";
  issueNote?: string;
}

export interface ScreenReaderWalkthrough {
  before: ScreenReaderStep[];
  after: ScreenReaderStep[];
  estimatedTimeSavedSec: number;
  blockersRemoved: number;
}

export interface DiffStats {
  additions: number;
  deletions: number;
  changedLines: number;
  unifiedDiff: string;
}

export type LlmProvider = "gemini" | "openai" | "anthropic" | "deterministic";

export interface AgentConfigInput {
  mode: "demo" | "url" | "html";
  demoId?: string;
  url?: string;
  html?: string;
  apiProvider?: "auto" | "gemini" | "openai" | "anthropic";
  apiKey?: string;
  model?: string;
}

export interface DemoSite {
  id: string;
  name: string;
  sector: string;
  url: string;
  tagline: string;
  story: string;
  html: string;
}

export interface RemediationResult {
  runId: string;
  sourceLabel: string;
  sourceUrl?: string;
  providerUsed: LlmProvider;
  modelUsed: string;
  iterationsCompleted: number;
  selfCorrectionTriggered: boolean;
  totalDurationMs: number;
  executiveSummary: string;
  originalHtml: string;
  patchedHtml: string;
  beforeAudit: AuditReport;
  afterAudit: AuditReport;
  patches: PatchItem[];
  trace: TraceStep[];
  screenReader: ScreenReaderWalkthrough;
  diff: DiffStats;
  markdownReport: string;
  prDescription: string;
  baseUrlForPreview?: string;
}

export type AgentStreamEvent =
  | { type: "meta"; runId: string; provider: LlmProvider; model: string; sourceLabel: string }
  | { type: "trace"; step: TraceStep }
  | { type: "audit"; stage: "before" | "verify"; iteration: number; audit: AuditReport }
  | { type: "complete"; result: RemediationResult }
  | { type: "error"; message: string };
