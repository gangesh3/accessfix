"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Eye,
  RefreshCw,
  RotateCcw,
  Sparkles,
  UserCheck,
} from "lucide-react";
import type { PatchItem } from "@/lib/types";

interface PatchReviewPanelProps {
  patches: PatchItem[];
  onToggle: (id: string) => void;
  onEditValue: (id: string, value: string) => void;
  onReverify: () => void;
  onResetAll: () => void;
  isDirty: boolean;
  canReset: boolean;
  isReverifying: boolean;
}

export function PatchReviewPanel({
  patches,
  onToggle,
  onEditValue,
  onReverify,
  onResetAll,
  isDirty,
  canReset,
  isReverifying,
}: PatchReviewPanelProps) {
  const [filter, setFilter] = useState<"all" | "review" | "retry" | "ai">("all");

  const counts = useMemo(
    () => ({
      all: patches.length,
      review: patches.filter((p) => p.needsHumanReview).length,
      retry: patches.filter((p) => p.iteration > 1).length,
      ai: patches.filter((p) => p.source === "ai").length,
      enabled: patches.filter((p) => p.enabled).length,
    }),
    [patches]
  );

  const visible = useMemo(() => {
    if (filter === "review") return patches.filter((p) => p.needsHumanReview);
    if (filter === "retry") return patches.filter((p) => p.iteration > 1);
    if (filter === "ai") return patches.filter((p) => p.source === "ai");
    return patches;
  }, [patches, filter]);

  return (
    <section
      aria-label="Human-in-the-loop patch approval queue"
      className="flex flex-col rounded-2xl border border-[#ddd8cc] bg-white shadow-[0_1px_2px_rgba(20,23,29,0.04)] overflow-hidden"
    >
      <div className="border-b border-[#e8e4da] bg-[#faf9f5] px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold tracking-tight text-[#14171d] inline-flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 text-[#0b6b4d]" aria-hidden="true" />
              Human-in-the-Loop Patch Review
            </h2>
            <p className="text-[11px] text-[#566070] mt-0.5 tabular-nums">
              {counts.enabled} of {counts.all} patches enabled · edit alt text/labels inline, then re-verify live.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canReset && (
              <button
                type="button"
                onClick={onResetAll}
                disabled={isReverifying}
                className="inline-flex items-center gap-1 rounded-lg border border-[#c4bdb0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#434c5c] hover:bg-[#efece4] disabled:opacity-60"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={onReverify}
              disabled={isReverifying || !isDirty}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                isDirty
                  ? "bg-[#1d4ed8] text-white hover:bg-[#1e40af]"
                  : "bg-[#efece4] text-[#566070] cursor-not-allowed"
              }`}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isReverifying ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {isReverifying ? "Re-verifying..." : "Apply & Re-Verify"}
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {(
            [
              ["all", `All (${counts.all})`],
              ["review", `Needs Review (${counts.review})`],
              ["retry", `Self-Corrected (${counts.retry})`],
              ["ai", `LLM Crafted (${counts.ai})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-md border px-2 py-1 text-[11px] font-semibold ${
                filter === id
                  ? "border-[#14171d] bg-[#14171d] text-white"
                  : "border-[#ddd8cc] bg-white text-[#434c5c] hover:bg-[#efece4]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <ul className="divide-y divide-[#efece4] max-h-[540px] overflow-y-auto">
        {visible.length === 0 && (
          <li className="px-4 py-8 text-center text-xs text-[#566070]">
            No patches match this filter.
          </li>
        )}
        {visible.map((patch) => {
          const inputId = `edit-${patch.id}`;
          return (
            <li
              key={patch.id}
              className={`px-4 py-3.5 transition-colors ${
                patch.enabled ? "bg-white" : "bg-[#f6f4ee]/80 opacity-75"
              }`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  id={`chk-${patch.id}`}
                  checked={patch.enabled}
                  onChange={() => onToggle(patch.id)}
                  className="mt-1 h-4 w-4 rounded border-[#c4bdb0] accent-[#0b6b4d] shrink-0"
                  aria-label={`Include patch: ${patch.title}`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <label
                      htmlFor={`chk-${patch.id}`}
                      className="text-sm font-semibold text-[#14171d] cursor-pointer"
                    >
                      {patch.title}
                    </label>
                    <span className="font-mono text-[10px] rounded border border-[#ddd8cc] bg-[#faf9f5] px-1.5 py-0.5 text-[#434c5c]">
                      {patch.wcagCriterion}
                    </span>
                    {patch.iteration > 1 && (
                      <span className="inline-flex items-center gap-1 rounded border border-[#f7c5c0] bg-[#fef0ee] px-1.5 py-0.5 text-[10px] font-semibold text-[#b42318]">
                        <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
                        Pass {patch.iteration}
                      </span>
                    )}
                    {patch.source === "ai" && (
                      <span className="inline-flex items-center gap-1 rounded border border-[#c7dbfe] bg-[#ebf2fe] px-1.5 py-0.5 text-[10px] font-semibold text-[#1d4ed8]">
                        <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                        AI
                      </span>
                    )}
                    {patch.needsHumanReview ? (
                      <span className="inline-flex items-center gap-1 rounded border border-[#f9d8a7] bg-[#fef4e6] px-1.5 py-0.5 text-[10px] font-semibold text-[#9a4d06]">
                        <Eye className="h-2.5 w-2.5" aria-hidden="true" />
                        Review wording
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded border border-[#b7e1cd] bg-[#e7f4ee] px-1.5 py-0.5 text-[10px] font-semibold text-[#0b6b4d]">
                        <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                        Auto-verified
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[#434c5c] leading-relaxed">
                    {patch.rationale}
                  </p>

                  {patch.editableField && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <label
                        htmlFor={inputId}
                        className="text-[11px] font-semibold text-[#434c5c]"
                      >
                        {patch.editableField.label}:
                      </label>
                      {patch.editableField.kind === "color" ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="color"
                            aria-label={`Color picker for ${patch.title}`}
                            value={
                              /^#[0-9a-fA-F]{6}$/.test(patch.editableField.value)
                                ? patch.editableField.value
                                : "#14171d"
                            }
                            onChange={(e) => onEditValue(patch.id, e.target.value)}
                            className="h-7 w-9 cursor-pointer rounded border border-[#c4bdb0] bg-white p-0.5"
                          />
                          <input
                            id={inputId}
                            type="text"
                            value={patch.editableField.value}
                            onChange={(e) => onEditValue(patch.id, e.target.value)}
                            className="w-28 rounded-lg border border-[#c4bdb0] bg-white px-2.5 py-1 font-mono text-xs text-[#14171d]"
                          />
                        </div>
                      ) : (
                        <input
                          id={inputId}
                          type="text"
                          value={patch.editableField.value}
                          onChange={(e) => onEditValue(patch.id, e.target.value)}
                          className="min-w-[240px] flex-1 rounded-lg border border-[#c4bdb0] bg-white px-2.5 py-1 text-xs text-[#14171d]"
                        />
                      )}
                    </div>
                  )}

                  {patch.reviewNote && (
                    <p className="mt-1 text-[11px] text-[#9a4d06]">
                      Note: {patch.reviewNote}
                    </p>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
