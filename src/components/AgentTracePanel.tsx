"use client";

import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { TraceStep } from "@/lib/types";

interface AgentTracePanelProps {
  steps: TraceStep[];
  isRunning: boolean;
  providerLabel: string;
  iterationsCompleted: number;
  selfCorrectionTriggered: boolean;
  totalDurationMs?: number;
}

const PHASE_META: Record<
  TraceStep["phase"],
  { label: string; colorClass: string; icon: typeof Activity }
> = {
  ingest: {
    label: "INGEST",
    colorClass: "bg-[#ebf2fe] text-[#1d4ed8] border-[#c7dbfe]",
    icon: Activity,
  },
  audit: {
    label: "AUDIT",
    colorClass: "bg-[#fef4e6] text-[#9a4d06] border-[#f9d8a7]",
    icon: AlertTriangle,
  },
  plan: {
    label: "PLAN",
    colorClass: "bg-[#efece4] text-[#434c5c] border-[#d3cdc0]",
    icon: Cpu,
  },
  patch: {
    label: "PATCH",
    colorClass: "bg-[#ebf2fe] text-[#1d4ed8] border-[#c7dbfe]",
    icon: Wrench,
  },
  verify: {
    label: "VERIFY",
    colorClass: "bg-[#e7f4ee] text-[#0b6b4d] border-[#b7e1cd]",
    icon: ShieldCheck,
  },
  "self-correct": {
    label: "RETRY",
    colorClass: "bg-[#fef0ee] text-[#b42318] border-[#f7c5c0]",
    icon: RefreshCw,
  },
  simulate: {
    label: "SIMULATE",
    colorClass: "bg-[#e7f4ee] text-[#0b6b4d] border-[#b7e1cd]",
    icon: Sparkles,
  },
  review: {
    label: "PACKAGE",
    colorClass: "bg-[#efece4] text-[#14171d] border-[#c4bdb0]",
    icon: CheckCircle2,
  },
};

export function AgentTracePanel({
  steps,
  isRunning,
  providerLabel,
  iterationsCompleted,
  selfCorrectionTriggered,
  totalDurationMs,
}: AgentTracePanelProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const toggle = (id: string) =>
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <section
      aria-label="Autonomous agent execution trace"
      className="flex flex-col rounded-2xl border border-[#ddd8cc] bg-white shadow-[0_1px_2px_rgba(20,23,29,0.04)] overflow-hidden"
    >
      <div className="border-b border-[#e8e4da] px-4 py-3.5 bg-[#faf9f5]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${
                isRunning
                  ? "bg-[#1d4ed8] animate-pulse"
                  : steps.length > 0
                  ? "bg-[#0b6b4d]"
                  : "bg-[#566070]"
              }`}
              aria-hidden="true"
            />
            <h2 className="text-sm font-bold tracking-tight text-[#14171d]">
              Agent Execution Trace
            </h2>
          </div>
          {totalDurationMs ? (
            <span className="font-mono text-[11px] font-medium text-[#566070] tabular-nums">
              {totalDurationMs} ms
            </span>
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="rounded-md border border-[#ddd8cc] bg-white px-2 py-0.5 font-mono text-[#434c5c]">
            {providerLabel}
          </span>
          {iterationsCompleted > 0 && (
            <span className="rounded-md border border-[#ddd8cc] bg-white px-2 py-0.5 font-medium text-[#434c5c] tabular-nums">
              {iterationsCompleted} pass{iterationsCompleted > 1 ? "es" : ""}
            </span>
          )}
          {selfCorrectionTriggered && (
            <span className="inline-flex items-center gap-1 rounded-md border border-[#f7c5c0] bg-[#fef0ee] px-2 py-0.5 font-semibold text-[#b42318]">
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Self-corrected
            </span>
          )}
        </div>
      </div>

      <ol className="divide-y divide-[#efece4] max-h-[680px] overflow-y-auto" aria-live="polite">
        {steps.length === 0 && !isRunning && (
          <li className="px-4 py-8 text-center text-sm text-[#566070]">
            Run any demo, URL, or pasted HTML to inspect live tool calls, re-audits, and self-correction passes.
          </li>
        )}

        {steps.map((step, index) => {
          const meta = PHASE_META[step.phase];
          const Icon = meta.icon;
          const isOpen = Boolean(expanded[step.id]);
          const hasDetails = step.details && Object.keys(step.details).length > 0;

          return (
            <li key={step.id} className="px-4 py-3 hover:bg-[#faf9f5] transition-colors">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex flex-col items-center shrink-0">
                  <span className="font-mono text-[10px] font-semibold text-[#566070] tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${meta.colorClass}`}
                    >
                      <Icon className="h-2.5 w-2.5" aria-hidden="true" />
                      {meta.label}
                    </span>
                    <span className="font-mono text-[11px] text-[#434c5c] truncate">
                      {step.toolName}()
                    </span>
                    <span className="ml-auto font-mono text-[10px] text-[#566070] tabular-nums">
                      {step.durationMs}ms
                    </span>
                  </div>
                  <p className="text-[13px] font-semibold text-[#14171d] leading-snug">
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[#434c5c] leading-relaxed">
                    {step.summary}
                  </p>
                  {hasDetails && (
                    <div className="mt-1.5">
                      <button
                        type="button"
                        onClick={() => toggle(step.id)}
                        aria-expanded={isOpen}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1d4ed8] hover:underline"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-3 w-3" aria-hidden="true" />
                        )}
                        {isOpen ? "Hide tool payload" : "Inspect tool payload"}
                      </button>
                      {isOpen && (
                        <pre className="mt-1.5 overflow-x-auto rounded-lg border border-[#ddd8cc] bg-[#f6f4ee] p-2.5 font-mono text-[11px] leading-relaxed text-[#14171d]">
                          {JSON.stringify(step.details, null, 2)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}

        {isRunning && (
          <li className="px-4 py-3 flex items-center gap-2.5 bg-[#ebf2fe]/60">
            <RefreshCw className="h-4 w-4 text-[#1d4ed8] animate-spin shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#1d4ed8]">
              Executing next verification step...
            </span>
          </li>
        )}
      </ol>
    </section>
  );
}
