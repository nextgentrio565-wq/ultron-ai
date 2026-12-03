# Ultron AI

**Ultron AI** is a unified, multi-model AI workspace combining adaptive reasoning, 4-AI Strong Debate, live web grounding, interactive code sandboxes, Study Pack & PDF generation, neural voice, and Phase 11.1 Adaptive Task Execution behind a single `IntelligenceOrchestrator`.

## Key Capabilities

- **Unified Multi-Model Routing (`server/providers/`)**: Dynamically routes across Gemini, OpenAI, Anthropic, DeepSeek, Perplexity, xAI Grok, Groq, and OpenRouter with health tracking, circuit breaking, and automatic fallback.
- **3-Layer Ultron Identity Lock (`server/identityKernel.ts`, `src/lib/textSanitizer.ts`)**: Ensures consistent Ultron AI persona across every provider, streaming SSE chunk, auxiliary workload, and task step while preserving third-person AI discussions and code blocks.
- **4-AI Strong Debate**: Multi-round council synthesis (Logic Checker, Critical Challenger, Fact & Code Verifier, Final Judge Ultron) with structured consensus graphs and verdict cards.
- **Adaptive Task Execution (Phase 11.1)**: Bounded multi-step planning with caller-scoped persistent checkpoints, conservative risk classification, server-authoritative approval tokens (`appr_*`), inline step modification, safe pause/resume/cancel, and truthful unknown-outcome reconciliation.
- **Workspace & Persistence**:
  - **Guest Mode**: Zero-friction local persistence in IndexedDB (`ultron_ai_workspace_db`) with automatic migration from legacy `localStorage` and quota-safe media pruning.
  - **Signed-In Mode**: Firebase Authentication + Firestore sync with strict owner-only security rules and revocable, expiring public share links.
- **5 Precision Themes**: `Ultron Crimson`, `Gemini Nebula`, `Emerald Matrix`, `Solar Obsidian`, and `Pure Daylight`, all powered by WCAG-verified CSS custom properties.

## Keyboard Shortcuts

- `Cmd/Ctrl + K` — Open sidebar and focus full-text thread search
- `Cmd/Ctrl + Shift + N` — Start a new conversation
- `Cmd/Ctrl + ,` — Toggle Settings
- `Enter` / `Shift + Enter` — Send message / insert newline
- `Escape` — Close open modals/drawers, stop voice playback, or abort active generation

## Environment Variables

Copy `.env.example` to `.env` and configure server-side provider keys as needed:

- `GEMINI_API_KEY` (required for primary Gemini routing, grounding, voice, and media)
- Optional multi-provider keys: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `PERPLEXITY_API_KEY`, `DEEPSEEK_API_KEY`, `XAI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`
- `APP_URL` and optional comma-separated `ALLOWED_HOSTS` for Vite dev server host allowlisting

## Local Development & Verification

```bash
# Install dependencies
npm install

# Run full-stack development server (Express + Vite middleware on port 3000)
npm run dev

# Run full automated test suite (Phases 1–11.1 + Ultron Identity Lock)
npx tsx --test tests/*.test.ts

# Run ESLint (including Firebase Security Rules checks) and TypeScript typecheck
npm run lint

# Build frontend (dist/index.html) and bundled Node server (dist/server.mjs)
npm run build

# Start production server
npm start
```

See `security_spec.md` for detailed Firestore, backend API, SSRF, task execution, and frontend security invariants.
