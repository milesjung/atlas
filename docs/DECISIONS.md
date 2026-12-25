# Decision log

2026-12-24 · Original proposal, approved with the scope changes in decision 06. Evidence is from public documentation. Account eligibility, SDK compatibility and actual charges remain untested.

## 01 · One local application

Keep §3 defaults. Node 24 meets [Next.js requirements](https://nextjs.org/docs/app/getting-started/installation). [Drizzle supports node:sqlite](https://orm.drizzle.team/docs/get-started-sqlite) and the installed runtime passed an FTS5 probe. Start with npm, one Node process and bounded synchronous queries. Measure event-loop delays before adding workers for database access. Defer vector search until a retrieval benchmark demonstrates a gap. Desktop packaging and remote access require separate reviews.

## 02 · Atlas owns continuity

Choose immutable messages with a single primary parent, branch pointers and merge citations. This keeps ancestry deterministic without copying prefixes or silently sharing sibling context. Per-request snapshots preserve what Atlas supplied. Navigation state, project evidence and agent memory have independent lifetimes. No provider sign-in is a history import. Use validated export files for migration.

## 03 · Prefer direct ChatGPT plan access

[OpenAI's integration guide](https://learn.chatgpt.com/cookbook/articles/sign-in-with-chatgpt) explicitly includes local personal projects. Reassess before distribution or hosting. [Developer guidance](https://developers.openai.com/siwc/quickstart) and [account guidance](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) describe different eligibility by app type. Do not hardcode a plan list.

- Use the [official registration and OAuth flow](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) with stable installation ID, state, PKCE and local callback. Check the actual inference grant separately from identity. Discover models after consent. Show workspace, shared limits and possible provider credit use. Respect revocation.
- Use [streaming Responses](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) with store false, stream true, instructions and complete selected input over HTTP. Inspect terminal errors even after HTTP success. [Preview constraints](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) exclude HTTP continuation IDs, hosted file search, temperature and max_output_tokens. Extract locally and gate direct inputs by model. Reserve output locally. Reject tasks requiring hard limits that the route cannot enforce. Cancellation cannot guarantee a cost ceiling.
- [Codex app-server](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) is an optional later tool runtime via a backend stdio subprocess. It adds thread, approval and token refresh lifecycle work without removing plan restrictions. Keep ordinary chat independent. Test expiry, restart and isolation before enabling.
- A separately selected [OpenAI API key](https://platform.openai.com/docs/api-reference/authentication) uses [separate API billing](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform).

## 04 · Claude access depends on the integration

[Plan guidance](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) covers personal plan-authenticated SDK and CLI use. [Claude Code policy](https://code.claude.com/docs/en/legal-and-compliance) permits user login to an unmodified binary under stated conditions and restricts developers offering Claude.ai login or plan limits inside another product. The [Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) does not establish an exemption for Atlas. Defer embedded plan login until Anthropic approval or explicit applicable guidance. Never extract CLI tokens. [Platform OAuth](https://platform.claude.com/docs/en/manage-claude/oauth-apps/overview) identity or linked billing does not establish a plan allowance.

Offer the [Claude API](https://platform.claude.com/docs/en/manage-claude/authentication) with an explicit server-side Developer API key. [Eligible linked Console organizations](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers) may receive plan-related API credits. They expire and paid balances, reload or invoicing may apply afterward. Label this API usage throughout. Defer SDK tools until the scope and approval boundaries are tested.

## 05 · Fail closed on route changes

Keep mock, plan and each API route distinct. Never inherit ambient keys as fallback. Require affirmative selection before external dispatch, including background tasks. Display route and potential credit use even when exact balances are unavailable. On expiry, unsupported options, missing consent or quota failure, stop and offer reconnection or explicit reselection. Record reported usage separately from estimates and unknowns. Recheck docs before integration and on SDK upgrades.

## 06 · Owner scope and implementation · 2026-12-25

The owner approved all seven implementation phases with ChatGPT as the exclusive live route for chat and agents. This supersedes previous API-key fallback proposals. Keep authentication modular. No Claude implementation, separate API charges, scraping or ambient keys. The offline simulator requires explicit selection. Account registration metadata is local. Bearer credentials are short-lived and held in memory only. Review the [registration flow](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) before changing it.

Context diagnostics use reviewed questions and exact-answer scoring, with reminders and explicit dispatch consent. Compaction uses attributed local extracts. The automatic agent option uses a deterministic three-step plan and a bounded dependency scheduler. Only the resulting model requests incur plan usage. Arbitrary external actions are unavailable. Technical verification uses isolated local data and mocked provider traffic.

## 07 · Review before delegation

The planner uses a separate confirmed ChatGPT request with the objective and fixed planning instructions. Atlas validates the resulting DAG, applies bounded allocations and clears file grants. It never runs a draft automatically. Semantic review similarly requires an explicitly selected second model and evidence anchored in a saved request and reply. Findings cannot change project instructions. A content-free ledger retains attempt counts and reported usage for audits and canaries when the underlying chat is deleted. Deleting the project removes that ledger.

## 08 · Local previews and desktop integration

Offline English OCR uses bundled recognition data. Scans and images are bounded by the document worker timeout. PDF preview depends on browser support. For full Office formatting, download the verified original. The optional [macOS launcher](DESKTOP.md) uses the same local server and the system browser. It references a trusted checkout, avoiding duplication of provider credentials or browser sessions.
