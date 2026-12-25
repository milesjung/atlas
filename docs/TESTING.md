# Verification plan and results

## Phase 0 · 2026-12-24

- Source baseline 34f3e102377d233a3f37dde7249a2de0c20686e2 contained only PROJECT_SPEC.md. Read all 967 lines. Compare against the baseline with `git diff --exit-code 34f3e10 -- PROJECT_SPEC.md`.
- macOS 26.7.3 arm64, Git 2.50.1, Node 24.21.0, npm 11.19.0, Codex CLI 0.162.1. Claude CLI absent from PATH. System SQLite 3.51.0 reports FTS5 enabled. Node SQLite 3.53.4 created an in-memory FTS5 virtual table successfully.
- Documentation checks passed for seven required files, 13 local links, all 18 acceptance criteria mapped and unchanged source SHA-256. Independent review identified an ambiguous current-turn rule. The architecture and Phase 4 regression plan now explicitly protect the current input on model switches. The owner review gate is recorded in the handoff.
- Two independent provider documentation reviews completed. See [evidence](DECISIONS.md). No login, account discovery, inference, credential access or billing test.
- Application tests, lint, type checks, builds and UI flows are unavailable in this documentation-only baseline. No feature acceptance claimed.

## Engineering gate from Phase 1

Proposed tools are Vitest for units and real temporary SQLite integration tests, Playwright for browser flows and npm scripts for reproducibility. Establish and verify these commands in Phase 1 before treating them as runnable.

1. Use a clean temporary data root, fixed fixtures, mock network and no provider secrets. Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and `npm run test:e2e` against the production build.
2. Exercise the affected roadmap journey manually, including keyboard operation, focus recovery, dark mode, error and empty states. Test reload and process restart. Test migrations on empty and previous-version data.
3. Run live checks separately only with authorized data and billing. Verify grant, model discovery, one minimal stream, cancellation, usage fidelity and revocation per enabled route. Simulate quota failure offline. Record skips explicitly.
4. Assign independent review for substantial changes. Fix and retest regressions. Record revision, environment, commands, pass/fail/skip, observed measurements, unresolved risks and acceptance coverage here. Refresh roadmap, handoff and affected documentation.

## Regression matrix

| Phase | Required checks |
|---|---|
| 1 | Reject forged origins, missing session, cross-project IDs and stale heads. Scan logs for seeded secrets. Simulate expired consent with a paid key present and assert zero fallback calls. Duplicate submission, midstream disconnect, stop race and crash must produce at most one committed result. Reopen and switch models with the expected history. |
| 2 | Fork first and middle turns, edit, regenerate and merge. Verify exact ancestry and sibling isolation. Pin and bookmark without altering model input. Seed 10,000 messages, measure scroll, search and jump latency, verify bounded DOM and correct target. Test import deduplication and move permissions. |
| 3 | Exercise version updates, excluded and oversized inputs, conflicting grants, hostile files, traversal and injected instructions. Compare preview to captured mock payload and source versions. |
| 4 | Assert the current turn appears exactly once or dispatch blocks on overflow, including after model switches. Check deterministic selection, output reserve, unknown counts, failed validation, restore, concurrent edits and cooldown. Check original history and citations after repeated compaction. Canary keys stay out of questions, diagnostics out of history and costs separate. |
| 5 | Reject cycles and excessive spawning. Race reservations against a shared cap. Verify handoff isolation, access log, timeout, retry safety and restart without duplicate effects. |
| 6 | Compare live and replayed graph state after duplicate and missing events. Replaying must cause zero external calls. Inspect only recorded actions. Verify cancel and rerun IDs. |
| 7 | Reconcile fixture totals including cached tokens and unknown charges. Restore offline and compare hashes, branches, checkpoints and events. Reject tampered backups. Repeat all §19 journeys. |

## Phase 1
Initial production build, typecheck, lint, 14 Vitest tests and one isolated Chrome production journey passed. Browser covered create project, offline streamed formatting, stop and reload. OAuth and usage simulated only. Review follow-ups are tracked in CONTEXT. No live Plus access verified.

## Integrated verification · 2026-12-25

Node 24.21.0 on macOS arm64. Isolated temporary workspaces. Run from the repository root after npm ci.

| Command | Observed |
|---|---|
| npm run typecheck | Passed |
| npm run lint | Passed for src and tests |
| npm test | 48 passed across 11 Vitest files in 15.84 seconds |
| npm run build | Passed with Next.js 16.5.3, webpack, one build worker |
| npx playwright install chromium --only-shell | Installed test browser |
| npm run test:e2e | Four passed against the production build in 43.3 seconds |
| npm start | Verified page and workspace HTTP 200 at 127.0.0.1:3000 |

The browser suite exercised project creation, Markdown streaming, cancellation, reload, retries on a fork, pin preservation, file upload, input inspection, compaction and restore, analytics, three local agents and graph replay. Replay did not submit a second workflow. An earlier startup race caused project save to fail before the first session cookie arrived. The client now waits for initialization and all journeys passed on rerun.

Other tests cover synthetic OAuth and provider streams, project and branch boundaries, scoped import and search with 10,000 messages, parser limits, checkpoints, isolated recall checks, safe failure of stale dispatch, scheduler concurrency and cancellation, backup round trip, scoped export privacy and corruption rejection. Independent QA reviewed the foundation and later integration. Consolidated verification followed implementation of dependent phases. Some worker agents hit usage limits before delivering final reports. Their changes were checked locally.

No live ChatGPT subscription, API billing, external provider stream, full browser benchmark of 10,000 turns, assistive technology audit or destructive restore over an existing workspace was tested. The restore CLI intentionally requires a new directory. Use ATLAS_TEST_CHROME=chrome for the system browser instead of the headless shell if installed.

## Roadmap follow-up · 2026-12-25

- `npm test` passed 62 tests in 14 files. Coverage now includes English OCR on a synthetic image and scanned PDF, transcript imports, project defaults, per-file agent access, accounting across deletion, evidence validation, planning permissions, DAG limits and graph projection.
- A clean staging copy of the production build passed ten Playwright journeys in 1.9 minutes. Automated axe scans checked ten views across two themes and mobile keyboard navigation. Light-theme contrast initially failed at 4.44:1. The muted text color was corrected and the rerun found no serious or critical violations in those checks. Manual assistive-technology review remains open.
- The long-history test imported 10,000 alternating messages. The final staging run measured 7,517 ms for import and render, 505 ms to scroll, 733 ms for a timeline jump, 2,030 ms for search including debounce and 203 ms to open a matching result. The transcript kept at most 80 messages mounted, with fewer than 60 timeline rows. These single-run observations on a loaded Mac are not service guarantees. The original result-open path refreshed the entire workspace and took 3,062 ms on the first run. Results already on the active path now navigate directly.
- Planner, audit and unavailable-model scenarios used local fakes. No live ChatGPT grant, inference, credits or billing were tested. The final usage ledger change was covered by the automated suite after staging. Empty or unreported usage is kept distinct from zero.
- Packaging verified the launcher property list, arm64 executable, local signature and refusal to overwrite an existing target. The initial startup probe timed out. A subsequent check verified the launcher → npm → Next process chain, the loopback listener and HTTP 200 on both the page and workspace API. The listener parser now ignores file descriptor records such as `f12` from macOS `lsof -Fpn`. Browser handoff and menu bar shutdown remain unconfirmed.
- npm reported zero known vulnerabilities after pinning nested math renderers to the top-level KaTeX version. Future results can change as advisories are updated.

## Agent Canvas · 2026-12-25

Working tree based on `codex/chat` at `7e40a7c`. Node 24.21.0 and installed lockfile dependencies. A staging copy kept Next build output separate from the active launcher. Playwright used its own temporary Atlas root and the explicit offline mock. Provider tests used fakes. No live account, external requests for inference or separate billing were involved.

- Type checking, lint and the production webpack build passed. Vitest passed 71 tests across 15 files. Three synthetic callback tests initially failed to bind under the sandbox and passed when loopback binding was available.
- Nine canvas unit tests cover stably ordered dependencies, cycles, rejected rewires, insertion, deletion, frame projection, copied grants, legacy history loading, draft isolation and undo.
- Six Chromium canvas journeys cover a reverse-created team, selection and framing, frame movement across reload, project and route isolation, undo and redo, invalid rewiring, keyboard text entry and connections, library CRUD, file revocation, explicit reset, pointer connections, connected creation and validation focus. The workflow regression builds its team from individual roles and verifies that replay and preparing a copy never start a second run.
- Set `ATLAS_SHOTS` to an empty output directory when running the canvas journeys to save the eight reference states and four additional dark, zoom and narrow views. Browser screenshots use example names entered through the UI. No canvas example is preloaded.
- Independent review caught editable and SVG keyboard scope, drag payload validation, duplicate empty-state content and frame focus. Visual checks led to explicit pixel padding around the graph, aligned cable ends and a command menu below the selected card. The zoom control now includes the visible percentage in its accessible name. Axe checks of the shell and empty editor passed in both themes. No manual screen reader or physical touch-device test was performed.
- Final full production run of `npm run test:e2e` passed all 16 journeys in 57.7 seconds, including the 10,000-message history regression. An exact History selector avoided a collision with a similarly named project. A transient header contrast failure during theme switching was fixed by changing foreground and background together. Source and browser test trees matched the staging copy. The baseline spec hash remains unchanged.

## Frame sizing and project buckets

Based on `f08d926`, the failing browser reproduction grew a manually drawn frame from about 209 × 164 to 585 × 386 flow units after checking and then unchecking a distant agent. The regression checks restoration, pointer resizing, undo, exact dimensions, reload and unchanged agent positions. Unit coverage also exercises movement, duplication and explicit fit.

Project checks cover the sidebar and keyboard creation paths, reload, project switching, archive with unsent text, stale selections, rejecting missing and archived destinations, and read-only global search from the project picker. A separate Chromium fixture with zero projects showed the project creation action and no message field. Independent review identified the search guard and narrow header cases. The first full run flagged an accessible-name mismatch on the shortcut hint. Moving the shortcut into the tooltip and keyboard metadata fixed it.

Final results on Node 24.21.0 — 74 Vitest tests and 19 Chromium journeys passed, including light and dark accessibility scans. TypeScript, ESLint and the isolated production build passed. No live inference was used.

## Canvas arrow continuity

On the prior build the agent drag detached the original SVG path. The regression checks that the path stays connected, the arrow marker resolves and the curve changes while dragging an agent, an expanded frame and a collapsed frame. The first fix exposed a Tidy layout regression because React Flow also needs measured tile dimensions. The corrected production build passed all 19 existing Chromium journeys. The new drag test initially grabbed before the layout settled. After waiting for a stable handle and moving across animation frames it passed three consecutive runs with zero missing samples. TypeScript, lint and the isolated build passed.
