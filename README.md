# AccessFix — Autonomous Web Accessibility Remediation Agent

> **Audit reports don't fix websites. Agents do.**
>
> Built for **AI Agent Hackathon 2026** (Cosmicraft Labs) · Theme: *Solving overlooked real-world problems with autonomous AI agents.*

---

## The Overlooked Problem

Over **96%** of public homepages fail basic accessibility checks — and the hardest-hit sites belong to **neighborhood pediatric clinics, municipal water utilities, public libraries, and small local businesses** that cannot afford dedicated accessibility engineers.

Existing tools (Lighthouse, WAVE, axe) stop at dumping intimidating red JSON/HTML error lists. **AccessFix closes the gap**: it autonomously inspects a page, plans minimal fixes, rewrites the HTML/CSS, **re-audits its own patches in a closed self-correcting loop**, simulates screen-reader and vision-impaired experiences, and packages PR-ready fixes for human sign-off.

---

## Live Agent Architecture

```mermaid
flowchart LR
  A["Target Input\n(Live URL / HTML / Demo)"] --> B["SSRF-Safe Ingest\n& DOM/CSS Parser"]
  B --> C["WCAG 2.1 AA Engine\n(17 Deterministic Rules)"]
  C --> D["Remediation Planner\n(Deterministic + LLM Semantic)"]
  D --> E["Minimal HTML/CSS Patcher\n(Iteration-Safe Replay)"]
  E --> F{"Re-Audit Verifier\n(Closed Loop <= 3 Passes)"}
  F -- "Issues remain\n(e.g. cascade conflict)" --> G["Self-Correction Escalation\n(High-specificity inline fix)"]
  G --> E
  F -- "Verified / Max passes" --> H["Assistive-Tech Simulator\n(Screen Reader + Vision Filters)"]
  H --> I["Human-in-the-Loop Review\n& PR / .patch / HTML Export"]
```

### Real Agentic Capabilities (Not a Chat Wrapper)
- **Tool-Calling Loop streamed live over SSE** (`/api/agent/run`): `safe_fetch_html` → `run_wcag_audit` → `plan_remediation` → optional `llm_synthesize_*` → `apply_patches` → `verify_wcag_audit` → `apply_self_correction_patches` → `simulate_screen_reader` → `build_review_package`.
- **Closed-Loop Self-Correction:** Pass 2/3 re-audits the *actual patched HTML*. For example, on the built-in **Riverview Water Utility** demo, Pass 1 adjusts `.soft-link` for white panels; the verifier catches that the same link class still falls below `4.5:1` on the `#fef2f2` outage banner and detects a newly exposed skipped heading (`<h1> → <h4>`), triggering autonomous Pass 2/3 escalation to reach **100/100**.
- **Deterministic W3C Contrast Math:** Parses `<style>` blocks, CSS specificity, `!important`, inline styles, and ancestor background alpha compositing, then solves the **nearest hue-preserving foreground color** meeting WCAG 2.1 AA (`4.5:1` normal / `3.0:1` large).
- **17 Real WCAG 2.1 AA Rules:** `html-has-lang`, `document-title`, `meta-viewport-zoom`, `color-contrast`, `image-alt` (including useless filenames like `IMG_2026_vaccine_chart.png`), `form-label`, `button-name`, `link-name-ambiguous`, `heading-order`, `landmark-main`, `skip-link`, `tabindex-positive`, `div-click-handler`, `table-headers`, `duplicate-id`, `autoplay-media`, `focus-outline-removed`.
- **Human-in-the-Loop Re-Verification** (`/api/agent/reverify`): Edit any generated `alt` text, label, title, or hex color inline — or uncheck individual patches — and re-run the real server-side WCAG audit and diff generator on demand.
- **Zero-Key Reliable Demo + Multi-Provider LLM Support:** Automatically supports **Gemini** (`gemini-2.5-flash`), **OpenAI** (`gpt-4o-mini`), or **Anthropic** (`claude-haiku-4-5-20251001`) via `.env` or an optional in-memory UI key drawer, with a transparent deterministic rule synthesizer fallback when no key is configured.

---

## Verified Benchmark Results (Built-In Real-World Demos)

| Demo Site | Baseline | After AccessFix | Passes | Self-Corrected | SR Blockers Removed |
| --- | :---: | :---: | :---: | :---: | :---: |
| **Maplewood Pediatric Clinic** | **22/100** (F, 26 issues) | **100/100** (A+, 0 issues) | 1 | No | 10 |
| **Riverview Water Utility** | **31/100** (F, 23 issues) | **100/100** (A+, 0 issues) | 3 | **Yes** | 7 |
| **Oakridge Public Library** | **31/100** (F, 20 issues) | **100/100** (A+, 0 issues) | 1 | No | 9 |

Reproduce anytime with:
```bash
npx tsx scripts/verify-engine.ts
```

---

## UI/UX & Accessibility Craft
- Warm Swiss editorial studio UI designed to be **WCAG 2.1 AA compliant itself** (skip link, semantic landmarks, `aria-live` status updates, crisp `:focus-visible` outlines, high-contrast semantic tokens).
- **Sandboxed Live Preview** (`allow-same-origin`, scripts disabled) with **Before/After** toggle and real SVG `feColorMatrix` **Vision Simulators** (`Deuteranopia`, `Protanopia`, `Grayscale`, `Low Vision`, `High Contrast`).
- **Screen-Reader Audio Walkthrough** powered by the browser Web Speech API (`Listen Before` vs `Listen After`).
- **1-Click Export Suite:** Download fixed standalone HTML, unified `.patch` diff, full Markdown compliance report, or copy a GitHub PR description.

---

## Security
- **SSRF-safe live URL fetcher:** Allows `http:`/`https:` only; blocks loopback, private/CGNAT/link-local IPs (including DNS resolution checks and manual redirect validation); enforces 8s timeout and 1.5 MB response cap.
- **XSS-safe iframe previews:** Untrusted HTML renders with scripts disabled (`sandbox="allow-same-origin"`).
- **Privacy:** Optional browser-supplied LLM API keys stay strictly in memory for the request lifecycle and are never persisted or logged.

---

## Local Setup

```bash
npm install
cp .env.example .env.local   # optional: add GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Production Build & Deployment (Vercel)

```bash
npm run build
npm start
```

Deploy directly to **Vercel** (zero native Chromium/Playwright binary dependencies — cold-starts in milliseconds on serverless Node runtime):
1. Push this repo to a **public GitHub repository**.
2. Import the repo in [Vercel](https://vercel.com/new) → click **Deploy**.
3. *(Optional)* Add `GEMINI_API_KEY` (or `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`) under **Project Settings → Environment Variables**.

---

## License

MIT — see [LICENSE](LICENSE).
