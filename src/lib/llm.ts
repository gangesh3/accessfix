import type { LlmProvider, WcagIssue } from "./types";

export interface ResolvedProvider {
  provider: LlmProvider;
  model: string;
  apiKey?: string;
}

export function resolveProvider(opts?: {
  apiProvider?: "auto" | "gemini" | "openai" | "anthropic";
  apiKey?: string;
  model?: string;
}): ResolvedProvider {
  const requested = opts?.apiProvider ?? "auto";
  const inlineKey = opts?.apiKey?.trim();

  if (inlineKey) {
    if (requested === "gemini" || (requested === "auto" && inlineKey.startsWith("AIza"))) {
      return {
        provider: "gemini",
        model: opts?.model?.trim() || "gemini-2.5-flash",
        apiKey: inlineKey,
      };
    }
    if (requested === "anthropic" || (requested === "auto" && inlineKey.startsWith("sk-ant-"))) {
      return {
        provider: "anthropic",
        model: opts?.model?.trim() || "claude-haiku-4-5-20251001",
        apiKey: inlineKey,
      };
    }
    return {
      provider: "openai",
      model: opts?.model?.trim() || "gpt-4o-mini",
      apiKey: inlineKey,
    };
  }

  if ((requested === "auto" || requested === "gemini") && process.env.GEMINI_API_KEY) {
    return {
      provider: "gemini",
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      apiKey: process.env.GEMINI_API_KEY,
    };
  }
  if ((requested === "auto" || requested === "openai") && process.env.OPENAI_API_KEY) {
    return {
      provider: "openai",
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      apiKey: process.env.OPENAI_API_KEY,
    };
  }
  if ((requested === "auto" || requested === "anthropic") && process.env.ANTHROPIC_API_KEY) {
    return {
      provider: "anthropic",
      model: process.env.ANTHROPIC_MODEL || "claude-haiku-4-5-20251001",
      apiKey: process.env.ANTHROPIC_API_KEY,
    };
  }

  return { provider: "deterministic", model: "accessfix-rule-synth-v1" };
}

export interface SemanticSuggestion {
  issueId: string;
  text: string;
  rationale: string;
  decorative?: boolean;
}

export interface LlmSynthesisOutput {
  pageTitle?: string;
  executiveSummary?: string;
  suggestions: SemanticSuggestion[];
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callProviderJson(
  resolved: ResolvedProvider,
  prompt: string
): Promise<string | null> {
  if (!resolved.apiKey || resolved.provider === "deterministic") return null;

  try {
    if (resolved.provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        resolved.model
      )}:generateContent?key=${encodeURIComponent(resolved.apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
    }

    if (resolved.provider === "openai") {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resolved.apiKey}`,
        },
        body: JSON.stringify({
          model: resolved.model,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "You are an expert WCAG 2.1 AA accessibility engineer. Always return valid JSON only.",
            },
            { role: "user", content: prompt },
          ],
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content ?? null;
    }

    if (resolved.provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: {
          "Content-Type": "application/json",
          "x-api-key": resolved.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: resolved.model,
          max_tokens: 1500,
          temperature: 0.2,
          system:
            "You are an expert WCAG 2.1 AA accessibility engineer. Return strict JSON only with no markdown commentary.",
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      return data.content?.find((c) => c.type === "text")?.text ?? null;
    }
  } catch {
    return null;
  }

  return null;
}

export async function synthesizeSemanticFixes(
  resolved: ResolvedProvider,
  pageContext: string,
  semanticIssues: WcagIssue[],
  beforeScore: number
): Promise<LlmSynthesisOutput | null> {
  if (resolved.provider === "deterministic" || !resolved.apiKey) {
    return null;
  }

  const compactIssues = semanticIssues.slice(0, 20).map((issue) => ({
    issueId: issue.id,
    ruleId: issue.ruleId,
    selector: issue.selector,
    snippet: issue.elementSnippet.slice(0, 200),
    hint: issue.evidence.contextHint ?? issue.evidence.placeholder ?? issue.evidence.src ?? "",
  }));

  const prompt = `Analyze this webpage excerpt and generate concise, human-friendly WCAG 2.1 AA remediation text for each listed issue.

PAGE CONTEXT (excerpt, initial score ${beforeScore}/100):
${pageContext.slice(0, 3500)}

ISSUES REQUIRING SEMANTIC TEXT:
${JSON.stringify(compactIssues, null, 2)}

Return JSON with this exact shape:
{
  "pageTitle": "concise descriptive HTML <title> (3-8 words)",
  "executiveSummary": "2 sentences summarizing the biggest real-world barriers fixed for screen-reader, low-vision, and keyboard users",
  "suggestions": [
    {
      "issueId": "exact issueId from input",
      "text": "for image-alt: clear alt text <= 12 words; for form-label: short label; for button-name: action verb; for link-name-ambiguous: specific destination text; for div-click-handler: button label",
      "rationale": "1 short sentence explaining why this helps assistive tech users",
      "decorative": false
    }
  ]
}
Never invent facts not supported by the snippet or context. Do not use words like 'image of' or 'picture of' in alt text.`;

  const raw = await callProviderJson(resolved, prompt);
  if (!raw) return null;

  const parsed = extractJsonObject(raw);
  if (!parsed) return null;

  const suggestionsRaw = Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
  const suggestions: SemanticSuggestion[] = [];
  for (const item of suggestionsRaw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.issueId === "string" && typeof obj.text === "string" && obj.text.trim()) {
      suggestions.push({
        issueId: obj.issueId,
        text: obj.text.trim().slice(0, 140),
        rationale:
          typeof obj.rationale === "string" && obj.rationale.trim()
            ? obj.rationale.trim().slice(0, 220)
            : "Provides a meaningful accessible name aligned with surrounding context.",
        decorative: Boolean(obj.decorative),
      });
    }
  }

  return {
    pageTitle:
      typeof parsed.pageTitle === "string" && parsed.pageTitle.trim()
        ? parsed.pageTitle.trim().slice(0, 100)
        : undefined,
    executiveSummary:
      typeof parsed.executiveSummary === "string" && parsed.executiveSummary.trim()
        ? parsed.executiveSummary.trim().slice(0, 500)
        : undefined,
    suggestions,
  };
}
