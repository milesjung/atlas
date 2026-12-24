# Development handoff · 2026-12-24

**Approved by owner.** Phase 1 offline journey verified, Phase 2 underway. All phases, ChatGPT subscription only for chat and agents, no paid API fallback. Offline mock for testing. Keep PROJECT_SPEC.md unchanged.

- Baseline [milesjung/atlas](https://github.com/milesjung/atlas) at 34f3e10 contained only the spec. Planning branch is codex/phase-0.
- One local server per data directory. Plan OAuth credentials stay in memory. No user account has been tested. Do not initiate inference for verification.
- Foundation is in place. Independent review flagged session validation, parallel servers and retry ancestry. Session guard and lock added. Phase 2 introduces branching for retry.
