"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Code,
  Copy,
  Download,
  FileCode2,
  FileText,
  Globe,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type {
  AgentStreamEvent,
  AuditReport,
  DemoSite,
  PatchItem,
  RemediationResult,
  TraceStep,
} from "@/lib/types";
import { AgentTracePanel } from "./AgentTracePanel";
import { PatchReviewPanel } from "./PatchReviewPanel";
import { PreviewWorkbench } from "./PreviewWorkbench";

type InputTab = "demo" | "url" | "html";

interface AccessFixStudioProps {
  demos: Array<Omit<DemoSite, "html">>;
}

const SAMPLE_PASTE_HTML = `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, user-scalable=no">
  <style>
    body { font-family: sans-serif; background: #fff; color: #333; padding: 20px; }
    .notice { color: #b5b5b5; font-size: 14px; }
    button:focus { outline: none; }
    .cta { background: #7ab8c2; color: #eaf7f9; display: inline-block; padding: 10px 16px; border-radius: 6px; }
  </style>
</head>
<body>
  <h1>Neighborhood Dental Care</h1>
  <p class="notice">Call before 5 PM for emergency toothache slots. <a href="/hours">Click here</a>.</p>
  <img src="clinic_front.jpg" width="120" height="80">
  <input type="email" placeholder="Patient email">
  <div class="cta" onclick="book()">Book Slot</div>
</body>
</html>`;

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function AccessFixStudio({ demos }: AccessFixStudioProps) {
  const [inputTab, setInputTab] = useState<InputTab>("demo");
  const [urlInput, setUrlInput] = useState("");
  const [htmlInput, setHtmlInput] = useState(SAMPLE_PASTE_HTML);
  const [serverConfig, setServerConfig] = useState<{
    provider: string;
    model: string;
    hasServerKey: boolean;
  }>({ provider: "deterministic", model: "accessfix-rule-synth-v1", hasServerKey: false });

  // Optional BYO API key held in React memory only (never stored or logged)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiProvider, setApiProvider] = useState<"auto" | "gemini" | "openai" | "anthropic">("auto");
  const [apiKey, setApiKey] = useState("");

  // Live run state
  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [trace, setTrace] = useState<TraceStep[]>([]);
  const [liveBeforeAudit, setLiveBeforeAudit] = useState<AuditReport | null>(null);
  const [liveMeta, setLiveMeta] = useState<{
    provider: string;
    model: string;
    sourceLabel: string;
  } | null>(null);
  const [result, setResult] = useState<RemediationResult | null>(null);

  // Human-in-the-loop patch edits
  const [patches, setPatches] = useState<PatchItem[]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [isReverifying, setIsReverifying] = useState(false);
  const [copiedPr, setCopiedPr] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const hasPatchChanges = useMemo(() => {
    if (!result) return false;
    return patches.some((p, idx) => {
      const orig = result.patches[idx];
      if (!orig) return false;
      return (
        p.enabled !== orig.enabled ||
        p.editableField?.value !== orig.editableField?.value
      );
    });
  }, [patches, result]);

  const workspaceRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.provider) setServerConfig(data);
      })
      .catch(() => {
        // default deterministic fallback
      });
  }, []);

  const activeProviderLabel = useMemo(() => {
    if (liveMeta) {
      return liveMeta.provider === "deterministic"
        ? "Deterministic Rule Synthesizer"
        : `${liveMeta.provider} (${liveMeta.model})`;
    }
    if (apiKey.trim()) {
      return `${apiProvider === "auto" ? "Custom Key" : apiProvider} (in-memory)`;
    }
    if (serverConfig.hasServerKey) {
      return `${serverConfig.provider} (${serverConfig.model})`;
    }
    return "Deterministic Engine (Keyless Ready)";
  }, [liveMeta, apiKey, apiProvider, serverConfig]);

  async function startAgentRun(payload: {
    mode: InputTab;
    demoId?: string;
    url?: string;
    html?: string;
  }) {
    setErrorMsg(null);
    setIsRunning(true);
    setTrace([]);
    setResult(null);
    setLiveBeforeAudit(null);
    setLiveMeta(null);
    setPatches([]);
    setIsDirty(false);
    setAnnouncement("AccessFix agent started analyzing webpage.");

    // Smoothly bring workspace into view
    setTimeout(() => {
      workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);

    try {
      const res = await fetch("/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          apiProvider,
          apiKey: apiKey.trim() || undefined,
        }),
      });

      if (!res.ok || !res.body) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error ?? `Request failed (${res.status}).`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const line = frame.trim();
          if (!line.startsWith("data:")) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          const event = JSON.parse(jsonStr) as AgentStreamEvent;

          if (event.type === "meta") {
            setLiveMeta({
              provider: event.provider,
              model: event.model,
              sourceLabel: event.sourceLabel,
            });
          } else if (event.type === "trace") {
            setTrace((prev) => [...prev, event.step]);
          } else if (event.type === "audit" && event.stage === "before") {
            setLiveBeforeAudit(event.audit);
          } else if (event.type === "complete") {
            setResult(event.result);
            setPatches(event.result.patches);
            setTrace(event.result.trace);
            setAnnouncement(
              `Remediation complete. Accessibility score improved from ${event.result.beforeAudit.score} to ${event.result.afterAudit.score} out of 100.`
            );
          } else if (event.type === "error") {
            setErrorMsg(event.message);
            setAnnouncement(`Agent error: ${event.message}`);
          }
        }
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to run AccessFix agent.";
      setErrorMsg(message);
      setAnnouncement(`Agent error: ${message}`);
    } finally {
      setIsRunning(false);
    }
  }

  const handleTogglePatch = (id: string) => {
    setPatches((prev) =>
      prev.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p))
    );
    setIsDirty(true);
  };

  const handleEditPatchValue = (id: string, value: string) => {
    setPatches((prev) =>
      prev.map((p) =>
        p.id === id && p.editableField
          ? { ...p, editableField: { ...p.editableField, value } }
          : p
      )
    );
    setIsDirty(true);
  };

  const handleResetPatches = async () => {
    if (!result) return;
    const restored = result.patches;
    setPatches(restored);
    setIsDirty(false);
    setIsReverifying(true);
    try {
      const res = await fetch("/api/agent/reverify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalHtml: result.originalHtml,
          sourceLabel: result.sourceLabel,
          executiveSummary: result.executiveSummary,
          iterations: result.iterationsCompleted,
          patches: restored,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setResult((prev) =>
          prev
            ? {
                ...prev,
                patchedHtml: data.patchedHtml,
                afterAudit: data.afterAudit,
                executiveSummary: data.executiveSummary,
                screenReader: data.screenReader,
                diff: data.diff,
                markdownReport: data.markdownReport,
                prDescription: data.prDescription,
              }
            : prev
        );
      }
    } finally {
      setIsReverifying(false);
    }
  };

  const handleReverify = async () => {
    if (!result) return;
    setIsReverifying(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/agent/reverify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalHtml: result.originalHtml,
          sourceLabel: result.sourceLabel,
          executiveSummary: result.executiveSummary,
          iterations: result.iterationsCompleted,
          patches,
        }),
      });
      if (!res.ok) throw new Error("Failed to re-verify edited patches.");
      const data = await res.json();
      setResult((prev) =>
        prev
          ? {
              ...prev,
              patchedHtml: data.patchedHtml,
              afterAudit: data.afterAudit,
              executiveSummary: data.executiveSummary,
              screenReader: data.screenReader,
              diff: data.diff,
              markdownReport: data.markdownReport,
              prDescription: data.prDescription,
            }
          : prev
      );
      setIsDirty(false);
      setAnnouncement(
        `Re-verification complete. Updated score is ${data.afterAudit.score} out of 100 with ${data.afterAudit.totalIssues} remaining findings.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Re-verification error.");
    } finally {
      setIsReverifying(false);
    }
  };

  const handleCopyPr = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.prDescription);
      setCopiedPr(true);
      setTimeout(() => setCopiedPr(false), 2000);
    } catch {
      downloadTextFile("PR_DESCRIPTION.md", result.prDescription, "text/markdown");
    }
  };

  const scoreDelta = result
    ? result.afterAudit.score - result.beforeAudit.score
    : 0;
  const fixedCount = result
    ? Math.max(0, result.beforeAudit.totalIssues - result.afterAudit.totalIssues)
    : 0;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Screen-reader live status region */}
      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-[#ddd8cc] bg-[#f6f4ee]/92 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#14171d] text-white shadow-xs">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="12" cy="5.5" r="2.2" fill="#5eead4" />
                <path
                  d="M4.5 9.5h15M12 9.5v5.5M9.2 20l2.8-5 2.8 5"
                  stroke="#ffffff"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold tracking-tight text-[#14171d]">
                  AccessFix
                </span>
                <span className="hidden sm:inline-block rounded-full border border-[#b7e1cd] bg-[#e7f4ee] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#0b6b4d]">
                  WCAG 2.1 AA Agent
                </span>
              </div>
              <p className="text-[11px] text-[#566070] leading-none mt-0.5">
                Audit · Patch · Self-Verify · Ship
              </p>
            </div>
          </div>

          <nav aria-label="Workspace tools" className="flex items-center gap-2">
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-[#ddd8cc] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#434c5c]">
              <span
                className="h-2 w-2 rounded-full bg-[#0b6b4d]"
                aria-hidden="true"
              />
              {activeProviderLabel}
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#c4bdb0] bg-white px-3 py-1.5 text-xs font-semibold text-[#14171d] hover:bg-[#efece4] transition-colors"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>AI Key</span>
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main id="main-content" className="flex-1">
        {/* Hero + Command Center */}
        <section className="paper-grid border-b border-[#ddd8cc]">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
            <div className="max-w-3xl">
              <p className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#c4bdb0] bg-white px-3 py-1 text-[11px] font-semibold text-[#434c5c]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0b6b4d]" aria-hidden="true" />
                Overlooked problem: 96% of small-clinic, school &amp; civic sites fail accessibility
              </p>
              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[56px] leading-[1.04] tracking-tight text-[#14171d]">
                Audit reports don&apos;t fix websites.{" "}
                <em className="italic text-[#0b6b4d]">Agents do.</em>
              </h1>
              <p className="mt-3 text-sm sm:text-base text-[#434c5c] leading-relaxed max-w-2xl">
                Existing checkers just dump intimidating error lists. AccessFix autonomously inspects DOM and CSS contrast, writes minimal patches, re-audits its own work in a self-correcting loop, simulates screen readers, and exports PR-ready fixes.
              </p>

              {/* 4-step Agent Loop Strip */}
              <ol
                aria-label="Autonomous agent workflow stages"
                className="mt-5 flex flex-wrap lg:flex-nowrap items-center gap-1.5 text-xs font-semibold text-[#434c5c]"
              >
                {[
                  "1. Audit 17 Rules",
                  "2. Minimal Patches",
                  "3. Re-Audit & Retry",
                  "4. Review & Export PR",
                ].map((label, idx) => (
                  <li key={label} className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="rounded-md border border-[#ddd8cc] bg-white px-2.5 py-1 text-[#14171d]">
                      {label}
                    </span>
                    {idx < 3 && (
                      <ArrowRight
                        className="hidden sm:inline h-3.5 w-3.5 text-[#566070] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </li>
                ))}
              </ol>
            </div>

            {/* Interactive Input Card */}
            <div className="mt-7 rounded-2xl border border-[#c4bdb0] bg-white p-4 sm:p-5 shadow-[0_6px_24px_rgba(20,23,29,0.06)]">
              <div
                role="tablist"
                aria-label="Select input source"
                className="mb-4 flex flex-wrap gap-1.5 border-b border-[#efece4] pb-3"
              >
                {(
                  [
                    { id: "demo", label: "Real-World Demos", icon: Sparkles },
                    { id: "url", label: "Scan Live URL", icon: Globe },
                    { id: "html", label: "Paste HTML", icon: Code },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = inputTab === t.id;
                  return (
                    <button
                      key={t.id}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => setInputTab(t.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                        active
                          ? "bg-[#14171d] text-white"
                          : "bg-[#f6f4ee] text-[#434c5c] hover:bg-[#efece4] hover:text-[#14171d]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {inputTab === "demo" && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {demos.map((demo) => (
                    <button
                      key={demo.id}
                      type="button"
                      disabled={isRunning}
                      onClick={() => startAgentRun({ mode: "demo", demoId: demo.id })}
                      className="group flex flex-col justify-between text-left rounded-xl border border-[#ddd8cc] bg-[#faf9f5] p-4 hover:border-[#0b6b4d] hover:bg-[#f2faf6] transition-all disabled:opacity-60"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wide text-[#566070]">
                            {demo.sector}
                          </span>
                          {demo.id === "water-utility" && (
                            <span className="rounded-full border border-[#f7c5c0] bg-[#fef0ee] px-2 py-0.5 text-[10px] font-bold text-[#b42318]">
                              Self-corrects
                            </span>
                          )}
                        </div>
                        <h2 className="text-base font-bold text-[#14171d] group-hover:text-[#0b6b4d] transition-colors">
                          {demo.name}
                        </h2>
                        <p className="mt-1 text-xs text-[#434c5c] leading-relaxed">
                          {demo.tagline}
                        </p>
                      </div>
                      <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#0b6b4d]">
                        Launch autonomous repair
                        <ArrowRight
                          className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {inputTab === "url" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    startAgentRun({ mode: "url", url: urlInput });
                  }}
                  className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
                >
                  <div className="flex-1">
                    <label
                      htmlFor="target-url-input"
                      className="block text-xs font-bold text-[#14171d] mb-1.5"
                    >
                      Public webpage URL (server-side SSRF-safe fetch)
                    </label>
                    <input
                      id="target-url-input"
                      type="url"
                      required
                      placeholder="https://example.org"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      className="w-full rounded-xl border border-[#c4bdb0] bg-[#faf9f5] px-4 py-2.5 text-sm text-[#14171d] placeholder:text-[#566070]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isRunning}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0b6b4d] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#08563e] disabled:opacity-60 transition-colors"
                  >
                    {isRunning ? (
                      <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    )}
                    Audit &amp; Fix URL
                  </button>
                </form>
              )}

              {inputTab === "html" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    startAgentRun({ mode: "html", html: htmlInput });
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label
                      htmlFor="paste-html-input"
                      className="block text-xs font-bold text-[#14171d] mb-1.5"
                    >
                      Raw HTML + CSS snippet (works offline, great for local components or templates)
                    </label>
                    <textarea
                      id="paste-html-input"
                      rows={6}
                      value={htmlInput}
                      onChange={(e) => setHtmlInput(e.target.value)}
                      className="w-full rounded-xl border border-[#c4bdb0] bg-[#faf9f5] p-3 font-mono text-xs leading-relaxed text-[#14171d]"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isRunning}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0b6b4d] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#08563e] disabled:opacity-60 transition-colors"
                    >
                      {isRunning ? (
                        <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                      )}
                      Audit &amp; Fix Markup
                    </button>
                  </div>
                </form>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-[#f2c4bf] bg-[#fef0ee] px-4 py-3 text-xs font-semibold text-[#b42318]"
                >
                  {errorMsg}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Active Agent Workspace */}
        <div
          ref={workspaceRef}
          className="mx-auto max-w-7xl px-4 py-7 sm:px-6 space-y-5"
        >
          {(isRunning || result || trace.length > 0) && (
            <>
              {/* Score Delta Hero Strip */}
              {result ? (
                <section
                  aria-label="Remediation outcome summary"
                  className="rounded-2xl border border-[#b7e1cd] bg-white p-5 shadow-[0_2px_10px_rgba(11,107,77,0.06)]"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                    <div className="space-y-2 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#e7f4ee] border border-[#b7e1cd] px-2.5 py-0.5 text-[11px] font-bold text-[#0b6b4d]">
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          Verified in {result.iterationsCompleted} pass{result.iterationsCompleted > 1 ? "es" : ""}
                        </span>
                        {result.selfCorrectionTriggered && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#fef0ee] border border-[#f7c5c0] px-2.5 py-0.5 text-[11px] font-bold text-[#b42318]">
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            Self-Correction Triggered
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-[#566070]">
                          Run #{result.runId} · {result.totalDurationMs} ms
                        </span>
                      </div>
                      <h2 className="text-xl font-extrabold tracking-tight text-[#14171d]">
                        {result.sourceLabel}
                      </h2>
                      <p className="text-sm text-[#434c5c] leading-relaxed">
                        {result.executiveSummary}
                      </p>
                    </div>

                    {/* Score Metrics */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0">
                      <div className="rounded-xl border border-[#ddd8cc] bg-[#faf9f5] px-3.5 py-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-[#566070]">
                          WCAG Score
                        </p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-[#0b6b4d] tabular-nums">
                          {result.beforeAudit.score}→{result.afterAudit.score}
                        </p>
                        <p className="text-[11px] font-semibold text-[#0b6b4d] tabular-nums">
                          {scoreDelta >= 0 ? "+" : ""}
                          {scoreDelta} pts ({result.afterAudit.grade})
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#ddd8cc] bg-[#faf9f5] px-3.5 py-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-[#566070]">
                          Violations
                        </p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-[#14171d] tabular-nums">
                          {fixedCount}/{result.beforeAudit.totalIssues}
                        </p>
                        <p className="text-[11px] text-[#434c5c] tabular-nums">
                          {result.afterAudit.totalIssues} remaining
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#ddd8cc] bg-[#faf9f5] px-3.5 py-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-[#566070]">
                          SR Blockers
                        </p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-[#14171d] tabular-nums">
                          {result.screenReader.blockersRemoved}
                        </p>
                        <p className="text-[11px] text-[#434c5c]">
                          spoken barriers fixed
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#ddd8cc] bg-[#faf9f5] px-3.5 py-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-[#566070]">
                          Patch Diff
                        </p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-[#14171d] tabular-nums">
                          +{result.diff.additions}
                        </p>
                        <p className="text-[11px] text-[#434c5c] tabular-nums">
                          -{result.diff.deletions} lines changed
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Export Toolbar */}
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#efece4] pt-3.5">
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          "accessfix-patched.html",
                          result.patchedHtml,
                          "text/html;charset=utf-8"
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#14171d] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#2a2f3a] transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Download Fixed HTML
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          "accessfix-remediation.patch",
                          result.diff.unifiedDiff,
                          "text/plain;charset=utf-8"
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#c4bdb0] bg-white px-3 py-2 text-xs font-semibold text-[#14171d] hover:bg-[#efece4]"
                    >
                      <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Download .patch
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyPr}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#c4bdb0] bg-white px-3 py-2 text-xs font-semibold text-[#14171d] hover:bg-[#efece4]"
                    >
                      {copiedPr ? (
                        <Check className="h-3.5 w-3.5 text-[#0b6b4d]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {copiedPr ? "Copied PR Markdown" : "Copy PR Description"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          "accessfix-wcag-report.md",
                          result.markdownReport,
                          "text/markdown;charset=utf-8"
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#c4bdb0] bg-white px-3 py-2 text-xs font-semibold text-[#14171d] hover:bg-[#efece4]"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      Download Audit Report (.md)
                    </button>
                  </div>
                </section>
              ) : liveBeforeAudit ? (
                <div className="rounded-2xl border border-[#f9d8a7] bg-[#fef4e6] px-5 py-3.5 flex items-center justify-between gap-3">
                  <span className="text-sm font-bold text-[#9a4d06]">
                    Baseline scan found {liveBeforeAudit.totalIssues} violations ({liveBeforeAudit.score}/100) — applying patches &amp; verifying...
                  </span>
                  <RefreshCw className="h-4 w-4 text-[#9a4d06] animate-spin" aria-hidden="true" />
                </div>
              ) : null}

              {/* Two-column Workspace */}
              <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] xl:grid-cols-[370px_1fr] gap-5 items-start">
                <div className="lg:sticky lg:top-[76px]">
                  <AgentTracePanel
                    steps={trace}
                    isRunning={isRunning}
                    providerLabel={activeProviderLabel}
                    iterationsCompleted={result?.iterationsCompleted ?? (isRunning ? 1 : 0)}
                    selfCorrectionTriggered={result?.selfCorrectionTriggered ?? false}
                    totalDurationMs={result?.totalDurationMs}
                  />
                </div>

                <div className="min-w-0 space-y-5">
                  {result && (
                    <>
                      <PreviewWorkbench
                        originalHtml={result.originalHtml}
                        patchedHtml={result.patchedHtml}
                        beforeAudit={result.beforeAudit}
                        afterAudit={result.afterAudit}
                        screenReader={result.screenReader}
                        diff={result.diff}
                        baseUrlForPreview={result.baseUrlForPreview}
                      />

                      <PatchReviewPanel
                        patches={patches}
                        onToggle={handleTogglePatch}
                        onEditValue={handleEditPatchValue}
                        onReverify={handleReverify}
                        onResetAll={handleResetPatches}
                        isDirty={isDirty}
                        canReset={hasPatchChanges}
                        isReverifying={isReverifying}
                      />
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#ddd8cc] bg-[#faf9f5] py-5 px-4 sm:px-6">
        <div className="mx-auto max-w-7xl flex flex-wrap items-center justify-between gap-2 text-xs text-[#566070]">
          <span>
            <strong className="text-[#14171d]">AccessFix</strong> — Built for AI Agent Hackathon 2026 (Cosmicraft Labs). Runs 17 deterministic WCAG 2.1 AA checks + optional LLM semantic synthesis.
          </span>
          <span>Always confirm automated patches with real assistive tech before production deploy.</span>
        </div>
      </footer>

      {/* In-Memory API Key Modal */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="api-settings-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#14171d]/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#c4bdb0] bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="api-settings-title" className="text-base font-bold text-[#14171d]">
                  Optional LLM Provider Settings
                </h2>
                <p className="mt-1 text-xs text-[#434c5c] leading-relaxed">
                  AccessFix works out of the box with its deterministic engine. Add a Gemini, OpenAI, or Anthropic key to upgrade semantic alt text, link descriptions, and executive summaries. Held in memory for your session only.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="rounded-lg p-1 text-[#434c5c] hover:bg-[#efece4]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="provider-select"
                  className="block text-xs font-bold text-[#14171d] mb-1"
                >
                  Provider
                </label>
                <select
                  id="provider-select"
                  value={apiProvider}
                  onChange={(e) =>
                    setApiProvider(
                      e.target.value as "auto" | "gemini" | "openai" | "anthropic"
                    )
                  }
                  className="w-full rounded-lg border border-[#c4bdb0] bg-[#faf9f5] px-3 py-2 text-sm text-[#14171d]"
                >
                  <option value="auto">Auto-detect from key prefix</option>
                  <option value="gemini">Google Gemini (gemini-2.5-flash)</option>
                  <option value="openai">OpenAI (gpt-4o-mini)</option>
                  <option value="anthropic">Anthropic (claude-haiku-4-5)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="api-key-input"
                  className="block text-xs font-bold text-[#14171d] mb-1"
                >
                  API Key (never stored or logged)
                </label>
                <input
                  id="api-key-input"
                  type="password"
                  placeholder="AIza... / sk-... / sk-ant-..."
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="w-full rounded-lg border border-[#c4bdb0] bg-[#faf9f5] px-3 py-2 font-mono text-xs text-[#14171d]"
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setApiKey("");
                  setApiProvider("auto");
                }}
                className="text-xs font-semibold text-[#b42318] hover:underline"
              >
                Clear key
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg bg-[#14171d] px-4 py-2 text-xs font-bold text-white hover:bg-[#2a2f3a]"
              >
                Save &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
