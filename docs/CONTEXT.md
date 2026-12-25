# Development handoff · 2026-12-25

The owner approved all seven implementation phases and selected ChatGPT plan authentication for both chats and agents. No API keys or separate paid billing. No Claude. The explicit offline mock exists for development only. Preserve PROJECT_SPEC.md unchanged.

The local branch codex/chat contains the Phase 1 foundation and the Phase 2–7 implementation. See [README](../README.md) to start and [the roadmap](ROADMAP.md) for remaining scope. The production server was started on 127.0.0.1:3000 and both page and workspace returned HTTP 200. Stop it before taking a backup or rebuilding in this checkout.

- Offline validation passed with 48 automated tests, four Chromium journeys, type checking, lint and a production build. See [test results](TESTING.md). Account access and real model usage remain unverified. Do not initiate sign-in or chargeable requests on the owner’s behalf.
- The session uses in-memory OAuth tokens. After restart, expiry or revocation, reconnect explicitly. Registration metadata is separate from backups. Native history requires a supported export.
- Review fixes include a single database owner, startup cookie ordering, protected auth mutations, branch-scoped inclusion, retry ancestry, changed file and connection checks, and cleanup of unreferenced project blobs. Long transcripts use a windowed view. Workspace metadata still loads all messages.
- Prioritize the owner’s live grant and model discovery feedback, then extend long-history performance tests, accessibility review and the remaining roadmap items. Dependency installation reported four low-severity findings. Review upgrades before distribution.
