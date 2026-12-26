"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  ExternalLink,
  Eye,
  FileWarning,
  Headphones,
  Square,
  Volume2,
} from "lucide-react";
import type {
  AuditReport,
  DiffStats,
  ScreenReaderWalkthrough,
} from "@/lib/types";

type WorkbenchTab = "preview" | "screen-reader" | "diff" | "audit";
type VisionFilter =
  | "none"
  | "deuteranopia"
  | "protanopia"
  | "achromatopsia"
  | "low-vision"
  | "high-contrast";

interface PreviewWorkbenchProps {
  originalHtml: string;
  patchedHtml: string;
  beforeAudit: AuditReport;
  afterAudit: AuditReport;
  screenReader: ScreenReaderWalkthrough;
  diff: DiffStats;
  baseUrlForPreview?: string;
}

const VISION_FILTERS: Array<{ id: VisionFilter; label: string }> = [
  { id: "none", label: "Standard Vision" },
  { id: "deuteranopia", label: "Deuteranopia" },
  { id: "protanopia", label: "Protanopia" },
  { id: "achromatopsia", label: "Grayscale" },
  { id: "low-vision", label: "Low Vision" },
  { id: "high-contrast", label: "High Contrast" },
];

function injectPreviewBase(html: string, baseUrl?: string): string {
  if (!baseUrl) return html;
  const safeBase = baseUrl.replace(/"/g, "&quot;");
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1><base href="${safeBase}">`);
  }
  return `<base href="${safeBase}">${html}`;
}

export function PreviewWorkbench({
  originalHtml,
  patchedHtml,
  beforeAudit,
  afterAudit,
  screenReader,
  diff,
  baseUrlForPreview,
}: PreviewWorkbenchProps) {
  const [tab, setTab] = useState<WorkbenchTab>("preview");
  const [viewMode, setViewMode] = useState<"side-by-side" | "before" | "after">(
    "side-by-side"
  );
  const [vision, setVision] = useState<VisionFilter>("none");
  const [severityFilter, setSeverityFilter] = useState<
    "all" | "critical" | "serious" | "moderate"
  >("all");
  const [speakingSide, setSpeakingSide] = useState<"before" | "after" | null>(
    null
  );
  const [activeSpokenIndex, setActiveSpokenIndex] = useState<number | null>(
    null
  );

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const beforeSrcDoc = useMemo(
    () => injectPreviewBase(originalHtml, baseUrlForPreview),
    [originalHtml, baseUrlForPreview]
  );
  const afterSrcDoc = useMemo(
    () => injectPreviewBase(patchedHtml, baseUrlForPreview),
    [patchedHtml, baseUrlForPreview]
  );

  const stopSpeech = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingSide(null);
    setActiveSpokenIndex(null);
  };

  const playTranscript = (side: "before" | "after") => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speakingSide === side) {
      stopSpeech();
      return;
    }
    stopSpeech();
    const list = side === "before" ? screenReader.before : screenReader.after;
    setSpeakingSide(side);
    let idx = 0;

    const speakNext = () => {
      if (idx >= list.length) {
        setSpeakingSide(null);
        setActiveSpokenIndex(null);
        return;
      }
      const step = list[idx];
      setActiveSpokenIndex(step.index);
      const utt = new SpeechSynthesisUtterance(
        `${step.role}. ${step.announcement}`
      );
      utt.rate = 1.05;
      utt.onend = () => {
        idx++;
        speakNext();
      };
      utt.onerror = () => {
        setSpeakingSide(null);
        setActiveSpokenIndex(null);
      };
      window.speechSynthesis.speak(utt);
    };

    speakNext();
  };

  const filteredIssues = useMemo(() => {
    if (severityFilter === "all") return beforeAudit.issues;
    return beforeAudit.issues.filter((i) => i.impact === severityFilter);
  }, [beforeAudit.issues, severityFilter]);

  const remainingKeySet = useMemo(
    () => new Set(afterAudit.issues.map((i) => `${i.ruleId}|${i.selector}`)),
    [afterAudit.issues]
  );

  const diffLines = useMemo(() => diff.unifiedDiff.split("\n"), [diff.unifiedDiff]);

  const tabs: Array<{ id: WorkbenchTab; label: string; icon: typeof Eye; badge?: string }> = [
    { id: "preview", label: "Visual Preview", icon: Eye },
    {
      id: "screen-reader",
      label: "Screen Reader",
      icon: Headphones,
      badge: `${screenReader.blockersRemoved} fixed`,
    },
    {
      id: "diff",
      label: "Code Diff",
      icon: Code2,
      badge: `+${diff.additions}/-${diff.deletions}`,
    },
    {
      id: "audit",
      label: "Audit Ledger",
      icon: FileWarning,
      badge: `${beforeAudit.totalIssues}→${afterAudit.totalIssues}`,
    },
  ];

  return (
    <section
      aria-label="Remediation comparison workbench"
      className="flex flex-col rounded-2xl border border-[#ddd8cc] bg-white shadow-[0_1px_2px_rgba(20,23,29,0.04)] overflow-hidden"
    >
      {/* Tab header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8e4da] bg-[#faf9f5] px-3 py-2">
        <div role="tablist" aria-label="Workbench views" className="flex flex-wrap gap-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={active}
                id={`tab-${t.id}`}
                aria-controls={`panel-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-[#14171d] text-white"
                    : "text-[#434c5c] hover:bg-[#efece4] hover:text-[#14171d]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {t.label}
                {t.badge && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                      active ? "bg-white/20 text-white" : "bg-[#efece4] text-[#434c5c]"
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* PREVIEW TAB */}
      {tab === "preview" && (
        <div role="tabpanel" id="panel-preview" aria-labelledby="tab-preview" className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg border border-[#ddd8cc] bg-[#f6f4ee] p-0.5">
              {(
                [
                  ["side-by-side", "Side by Side"],
                  ["before", "Original"],
                  ["after", "Patched"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setViewMode(id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    viewMode === id
                      ? "bg-white text-[#14171d] shadow-xs"
                      : "text-[#434c5c] hover:text-[#14171d]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <label
                htmlFor="vision-simulator"
                className="text-xs font-semibold text-[#434c5c]"
              >
                Vision simulation:
              </label>
              <select
                id="vision-simulator"
                value={vision}
                onChange={(e) => setVision(e.target.value as VisionFilter)}
                className="rounded-lg border border-[#c4bdb0] bg-white px-2.5 py-1 text-xs font-medium text-[#14171d]"
              >
                {VISION_FILTERS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            className={`grid gap-4 ${
              viewMode === "side-by-side" ? "grid-cols-1 xl:grid-cols-2" : "grid-cols-1"
            }`}
          >
            {(viewMode === "side-by-side" || viewMode === "before") && (
              <div className="flex flex-col rounded-xl border border-[#f2c4bf] overflow-hidden bg-white">
                <div className="flex items-center justify-between border-b border-[#f2c4bf] bg-[#fef0ee] px-3 py-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#b42318]">
                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Before Remediation
                  </span>
                  <span className="font-mono text-xs font-bold text-[#b42318] tabular-nums">
                    {beforeAudit.score}/100 ({beforeAudit.grade})
                  </span>
                </div>
                <iframe
                  title="Original webpage preview before AccessFix remediation"
                  sandbox="allow-same-origin"
                  srcDoc={beforeSrcDoc}
                  className={`h-[480px] w-full bg-white sim-${vision}`}
                />
              </div>
            )}

            {(viewMode === "side-by-side" || viewMode === "after") && (
              <div className="flex flex-col rounded-xl border border-[#b7e1cd] overflow-hidden bg-white">
                <div className="flex items-center justify-between border-b border-[#b7e1cd] bg-[#e7f4ee] px-3 py-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0b6b4d]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    After AccessFix
                  </span>
                  <span className="font-mono text-xs font-bold text-[#0b6b4d] tabular-nums">
                    {afterAudit.score}/100 ({afterAudit.grade})
                  </span>
                </div>
                <iframe
                  title="Patched webpage preview after AccessFix remediation"
                  sandbox="allow-same-origin"
                  srcDoc={afterSrcDoc}
                  className={`h-[480px] w-full bg-white sim-${vision}`}
                />
              </div>
            )}
          </div>

          <p className="mt-2.5 text-[11px] text-[#566070]">
            Rendered inside sandboxed iframes with scripts disabled for safety. Try switching Vision simulation to see how low-vision and color-blind visitors experience the contrast fixes.
          </p>
        </div>
      )}

      {/* SCREEN READER TAB */}
      {tab === "screen-reader" && (
        <div
          role="tabpanel"
          id="panel-screen-reader"
          aria-labelledby="tab-screen-reader"
          className="p-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ddd8cc] bg-[#faf9f5] px-3.5 py-2.5">
            <div className="text-xs text-[#434c5c]">
              <strong className="text-[#14171d]">{screenReader.blockersRemoved} spoken blockers removed</strong>{" "}
              · est.{" "}
              <strong className="text-[#0b6b4d] tabular-nums">
                {screenReader.estimatedTimeSavedSec}s saved
              </strong>{" "}
              per visitor session. Click listen to hear your browser&apos;s speech synthesizer read each path.
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => playTranscript("before")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#f2c4bf] bg-[#fef0ee] px-2.5 py-1.5 text-xs font-semibold text-[#b42318] hover:bg-[#fce2df]"
              >
                {speakingSide === "before" ? (
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {speakingSide === "before" ? "Stop Before" : "Listen Before"}
              </button>
              <button
                type="button"
                onClick={() => playTranscript("after")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#b7e1cd] bg-[#e7f4ee] px-2.5 py-1.5 text-xs font-semibold text-[#0b6b4d] hover:bg-[#d5ede1]"
              >
                {speakingSide === "after" ? (
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {speakingSide === "after" ? "Stop After" : "Listen After"}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[#f2c4bf] overflow-hidden">
              <div className="bg-[#fef0ee] px-3 py-2 text-xs font-bold text-[#b42318] border-b border-[#f2c4bf]">
                Before — Blind / Keyboard Visitor Hears
              </div>
              <ol className="divide-y divide-[#efece4] max-h-[440px] overflow-y-auto">
                {screenReader.before.map((step) => {
                  const isActive =
                    speakingSide === "before" && activeSpokenIndex === step.index;
                  return (
                    <li
                      key={`b-${step.index}`}
                      className={`px-3 py-2.5 text-xs ${
                        isActive
                          ? "bg-[#fef0ee] ring-2 ring-inset ring-[#b42318]"
                          : "bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="font-mono text-[10px] font-semibold uppercase text-[#566070]">
                          {step.index}. {step.role}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            step.severity === "good"
                              ? "bg-[#e7f4ee] text-[#0b6b4d]"
                              : step.severity === "warn"
                              ? "bg-[#fef4e6] text-[#9a4d06]"
                              : "bg-[#fef0ee] text-[#b42318]"
                          }`}
                        >
                          {step.severity === "good"
                            ? "Clear"
                            : step.severity === "warn"
                            ? "Ambiguous"
                            : "Barrier"}
                        </span>
                      </div>
                      <p className="font-medium text-[#14171d]">{step.announcement}</p>
                      {step.issueNote && (
                        <p className="mt-0.5 text-[11px] text-[#b42318]">{step.issueNote}</p>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="rounded-xl border border-[#b7e1cd] overflow-hidden">
              <div className="bg-[#e7f4ee] px-3 py-2 text-xs font-bold text-[#0b6b4d] border-b border-[#b7e1cd]">
                After AccessFix — Clear Spoken Navigation
              </div>
              <ol className="divide-y divide-[#efece4] max-h-[440px] overflow-y-auto">
                {screenReader.after.map((step) => {
                  const isActive =
                    speakingSide === "after" && activeSpokenIndex === step.index;
                  return (
                    <li
                      key={`a-${step.index}`}
                      className={`px-3 py-2.5 text-xs ${
                        isActive
                          ? "bg-[#e7f4ee] ring-2 ring-inset ring-[#0b6b4d]"
                          : "bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="font-mono text-[10px] font-semibold uppercase text-[#566070]">
                          {step.index}. {step.role}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            step.severity === "good"
                              ? "bg-[#e7f4ee] text-[#0b6b4d]"
                              : "bg-[#fef4e6] text-[#9a4d06]"
                          }`}
                        >
                          {step.severity === "good" ? "Accessible" : "Review"}
                        </span>
                      </div>
                      <p className="font-medium text-[#14171d]">{step.announcement}</p>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* DIFF TAB */}
      {tab === "diff" && (
        <div role="tabpanel" id="panel-diff" aria-labelledby="tab-diff" className="p-4">
          <div className="mb-2.5 flex items-center justify-between text-xs">
            <span className="font-semibold text-[#14171d]">
              Unified HTML/CSS Patch Diff
            </span>
            <span className="font-mono tabular-nums">
              <span className="text-[#0b6b4d] font-semibold">+{diff.additions}</span>{" "}
              <span className="text-[#b42318] font-semibold">-{diff.deletions}</span>{" "}
              <span className="text-[#566070]">({diff.changedLines} changed lines)</span>
            </span>
          </div>
          <div className="max-h-[520px] overflow-auto rounded-xl border border-[#ddd8cc] bg-[#14171d] p-3 font-mono text-[11px] leading-relaxed">
            {diffLines.map((line, i) => {
              let cls = "text-[#d4d8e1]";
              if (line.startsWith("+++") || line.startsWith("---")) {
                cls = "text-[#e5e7eb] font-bold";
              } else if (line.startsWith("@@")) {
                cls = "text-[#93c5fd] bg-[#1e3a5f]/50";
              } else if (line.startsWith("+")) {
                cls = "text-[#a7f3d0] bg-[#0b6b4d]/30";
              } else if (line.startsWith("-")) {
                cls = "text-[#fecaca] bg-[#b42318]/30";
              }
              return (
                <div key={i} className={`whitespace-pre px-1.5 rounded-xs ${cls}`}>
                  {line || " "}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* AUDIT LEDGER TAB */}
      {tab === "audit" && (
        <div role="tabpanel" id="panel-audit" aria-labelledby="tab-audit" className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(["all", "critical", "serious", "moderate"] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setSeverityFilter(level)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold capitalize ${
                    severityFilter === level
                      ? "border-[#14171d] bg-[#14171d] text-white"
                      : "border-[#ddd8cc] bg-[#faf9f5] text-[#434c5c] hover:bg-[#efece4]"
                  }`}
                >
                  {level}
                  {level === "all"
                    ? ` (${beforeAudit.totalIssues})`
                    : ` (${beforeAudit.byImpact[level]})`}
                </button>
              ))}
            </div>
            <span className="text-xs font-semibold text-[#0b6b4d] tabular-nums">
              {afterAudit.totalIssues === 0
                ? "All violations resolved"
                : `${afterAudit.totalIssues} still open`}
            </span>
          </div>

          <ul className="divide-y divide-[#efece4] max-h-[500px] overflow-y-auto rounded-xl border border-[#ddd8cc]">
            {filteredIssues.map((issue) => {
              const stillOpen = remainingKeySet.has(`${issue.ruleId}|${issue.selector}`);
              return (
                <li key={issue.id} className="p-3.5 bg-white">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        issue.impact === "critical"
                          ? "border-[#f2c4bf] bg-[#fef0ee] text-[#b42318]"
                          : issue.impact === "serious"
                          ? "border-[#f9d8a7] bg-[#fef4e6] text-[#9a4d06]"
                          : "border-[#d3cdc0] bg-[#efece4] text-[#434c5c]"
                      }`}
                    >
                      {issue.impact}
                    </span>
                    <a
                      href={issue.wcagUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#1d4ed8] hover:underline"
                    >
                      WCAG {issue.wcagCriterion}
                      <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                    </a>
                    <span
                      className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        stillOpen
                          ? "bg-[#fef0ee] text-[#b42318]"
                          : "bg-[#e7f4ee] text-[#0b6b4d]"
                      }`}
                    >
                      {stillOpen ? "Open" : "Verified Fixed"}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#14171d]">{issue.title}</p>
                  <p className="mt-0.5 text-xs text-[#434c5c]">{issue.description}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                    <code className="rounded bg-[#f6f4ee] border border-[#ddd8cc] px-1.5 py-0.5 font-mono text-[#14171d]">
                      {issue.selector}
                    </code>
                    {issue.evidence.fgColor && issue.evidence.bgColor && (
                      <span className="inline-flex items-center gap-1.5 rounded border border-[#ddd8cc] bg-white px-2 py-0.5 font-mono">
                        <span
                          className="inline-block h-3 w-3 rounded-xs border border-black/15"
                          style={{ backgroundColor: issue.evidence.fgColor }}
                          aria-hidden="true"
                        />
                        {issue.evidence.fgColor} on
                        <span
                          className="inline-block h-3 w-3 rounded-xs border border-black/15"
                          style={{ backgroundColor: issue.evidence.bgColor }}
                          aria-hidden="true"
                        />
                        {issue.evidence.bgColor}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
