# ULTRON AI — Capability Matrix & Verification Status

Every capability in ULTRON AI is classified using strict, evidence-based status labels:
- **Fully implemented**: End-to-end backend service, API route, UI surface, and automated regression test coverage verified locally.
- **Partially implemented**: Core workflow works locally, with optional external enrichments operating in fallback mode when external credentials or network services are unconfigured.
- **Blocked by external service/credential**: Requires an external runtime binary or live third-party credential not present in the container environment.
- **Unsupported (By Design)**: Explicitly prohibited for safety, licensing, or compliance reasons.

| Capability Domain | Feature / Module | Status | Implementation & Provenance Notes |
| :--- | :--- | :--- | :--- |
| **Core Assistant (V1)** | Unified `IntelligenceOrchestrator` & `ModelRouter` | **Fully implemented** | Enforces 4 approved V1 chat models (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b`). |
| **Core Assistant (V1)** | 5-Agent Council Debate Engine | **Fully implemented** | Multi-turn structured synthesis across 5 distinct analytical roles. |
| **Core Assistant (V1)** | 6 Executable Task Capabilities & Checksum Gate | **Fully implemented** | Server-authoritative approval state machine with SHA-256 integrity checks. |
| **Core Assistant (V1)** | Caller-Partitioned Skill Lifecycle Registry | **Fully implemented** | Persistent JSON-backed registry (`/api/skills/*`) partitioned by authenticated caller ID. |
| **AI Tools Discovery** | 17-Category Verified AI Tools Catalog | **Fully implemented** | 24 verified tools across all 17 required categories with explicit pricing provenance (`Pricing not verified` when unverified) and license metadata. |
| **AI Tools Discovery** | Multi-Criteria Search & Recommendation Engine | **Fully implemented** | Filters by category, pricing model, open-source requirement, and skill level; generates transparent suitability rationale. |
| **AI Tools Discovery** | Community Tier Ranking (`S`/`A`/`B`/`C`/`D`) & Reviews | **Fully implemented** | One vote per caller per tool; 0 votes = `UNRANKED`; automated spam/injection moderation on reviews; zero fabricated reviews. |
| **AI Tools Discovery** | Official GitHub Repository Intelligence | **Fully implemented** | SSRF-safe `https://api.github.com/repos/{owner}/{repo}` lookup with `BoundedTtlCache` and deterministic catalog fallback when offline/rate-limited. |
| **Creative Studio** | Approval-Gated Brand Profile Extraction | **Fully implemented** | Rejects external website fetch unless `userApprovedExternalFetch === true` (`403 EXTERNAL_FETCH_APPROVAL_REQUIRED`). |
| **Creative Studio** | 7-Format Marketing Campaign Generator | **Fully implemented** | Generates `instagram_post`, `short_video_script`, `youtube_description`, `linkedin_post`, `ad_copy`, `marketing_email`, and `content_calendar`. |
| **Development Studio** | Sandboxed Frontend Generator & Revision Diff | **Fully implemented** | Generates HTML/CSS/JS bundles rendered inside `<iframe sandbox="allow-scripts">` with version history and line-level diff summaries. |
| **Creative Studio** | Visual Studio Moodboard & Structured Prompt Builder | **Fully implemented** | Builds curated color palettes, typography pairings, composition guidelines, and copyable prompts without claiming local GPU diffusion rendering. |
| **Automation Studio** | Natural-Language Workflow Builder & DAG | **Fully implemented** | Compiles prompts into inspectable workflows linked to `IntelligenceOrchestrator` task plans, checkpoints, and approval gates. |
| **Automation Studio** | Unattended 24/7 Background Cron Daemon | **Unsupported (By Design)** | Disclosed as `on_demand_only_no_24x7_daemon` because the runtime is an on-demand container without persistent background cron workers. |
| **Learning Studio** | Memory Palace Builder & Recall Assessment | **Fully implemented** | Interactive spatial loci assignment and deterministic recall scoring. |
| **Learning Studio** | SM-2 Spaced Repetition Flashcard Engine | **Fully implemented** | Computes `easinessFactor`, `intervalDays`, `repetitions`, and `nextDueAt` per SuperMemo-2 rules. |
| **Learning Studio** | Skill Learning Roadmap & Challenge Generator | **Fully implemented** | Generates milestones, sub-skills, and approximate practice budgets with honest non-guarantee disclaimers. |
| **Learning Studio** | Box Breathing Timer & Habit Streak Tracker | **Fully implemented** | 4-4-4-4 box breathing timer with general wellness disclaimer and daily habit streak tracking. |
| **Trading Studio** | Open-Source Engine Audit & Licensing Matrix | **Fully implemented** | Documents `Freqtrade` (GPL-3.0-only, isolated), `Hummingbot` (Apache-2.0), `QuantConnect LEAN` (Apache-2.0), and `Jesse` (MIT). |
| **Trading Studio** | Technical Indicators & Historical Backtester | **Fully implemented** | Deterministic `SMA`, `EMA`, `RSI`, `MACD`, `Bollinger Bands`, `Sharpe Ratio`, and `Max Drawdown` on verified historical datasets (`BTC-USD-HIST`, `SPY-HIST`) or user-supplied candles; returns `unavailable_unconfigured` for unconfigured live tickers. |
| **Trading Studio** | Virtual Paper Trading Simulator | **Fully implemented** | Virtual $100,000 paper account with configurable fee/slippage bps, position tracking, and realized/unrealized PnL. |
| **Trading Studio** | Real-Money / Live Exchange Order Execution | **Unsupported (By Design)** | Hard-blocked by server (`403 LIVE_TRADING_DISABLED`) and Firestore security rules (`liveTradingAllowed == false`). |
| **World Intelligence** | Open-Source Maps, Places & Road Routing | **Fully implemented** | Serialized rate-limited Nominatim/Overpass queries and OSRM road geometry with explicit geodesic fallback labeling. |
| **Firestore Security** | Local Java Emulator Execution in AI Studio Container | **Blocked by external service/credential** | Static & structural rules verification runs via `npm test`; full `@firebase/rules-unit-testing` Java emulator suite is configured in `.github/workflows/ci.yml` (Java binary is absent in the AI Studio container image). |
