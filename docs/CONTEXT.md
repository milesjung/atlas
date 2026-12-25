# Development handoff · 2026-12-25

The owner approved all seven implementation phases and selected ChatGPT plan authentication for both chats and agents. No API keys or separate paid billing. No Claude. The explicit offline mock exists for development only. Preserve PROJECT_SPEC.md unchanged.

The published branch codex/chat contains the Phase 1 foundation and the Phase 2–7 implementation. See [README](../README.md) to start and [the roadmap](ROADMAP.md) for remaining scope. The macOS launcher started the production server on 127.0.0.1:3000 and both page and workspace returned HTTP 200. Use Stop Atlas and Quit from the menu bar before taking a backup or rebuilding in this checkout.

- Offline validation passed with 62 automated tests, ten Chromium journeys, type checking, lint and a production build. See [test results](TESTING.md). Account access and real model usage remain unverified. Do not initiate sign-in or chargeable requests on the owner’s behalf.
- The session uses in-memory OAuth tokens. After restart, expiry or revocation, reconnect explicitly. Registration metadata is separate from backups. Native history requires a supported export.
- Review fixes include a single database owner, startup cookie ordering, protected auth mutations, branch-scoped inclusion, retry ancestry, changed file and connection checks, and cleanup of unreferenced project blobs. Long transcripts use a windowed view. Workspace metadata still loads all messages.
- Follow-up delivered persisted project model defaults, JSON Lines and transcript imports, local English OCR, file-level agent reads, independent reviews, model-generated plans, group collapse, keyboard navigation, analytics and a macOS menu bar launcher. The spec remains unchanged.
- Waiting on owner-side Plus sign-in to confirm a real grant. Follow up on longer-history pagination, manual assistive-technology testing and confirming browser handoff and menu bar shutdown. See [desktop setup](DESKTOP.md). Keep the npm lockfile override for KaTeX until upstream math renderers support the current version directly.
