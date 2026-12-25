# Atlas architecture

## Running implementation · 2026-12-25

A single Node 24 process serves Next.js on loopback. React uses Tailwind, Radix Dialog, Lucide, local CSS, Zustand notifications and local component state. The SVG timeline windows nodes and the transcript mounts at most 80 messages at a time. React Flow renders the editable Agent Canvas and the separate recorded activity graph. The project uses Radix directly instead of generating a shadcn component library.

| Module under src/server | Responsibility |
|---|---|
| store, navigation, search | Core migration, Drizzle query builder with node:sqlite, project CRUD, immutable parent chains, branch triggers, marks, FTS5 and imports |
| guard, chatgpt, provider, mock | Loopback request checks, session and OAuth state, account catalog and explicit streaming routes. No API key path |
| runs, assemble | Atomic message acceptance, per-turn input snapshots, durable token events, cancellation and usage |
| files, checkpoints, health, diagnostics, audit | Hash-addressed files, extraction workers, scoped retrieval, original-turn compaction, budgets and opt-in recall checks |
| agents, planner, usage, analytics | Validated draft plans, fixed allocation DAG scheduler, ordered workflow events, project metrics and a content-free diagnostic usage ledger |

The client obtains an HttpOnly local session from GET /api using the x-atlas header. POST /api dispatches typed actions. The client validates a live chat preview with a digest before send. Repeating a request key returns an error and never starts a duplicate request. GET /api?stream=ID replays persisted events after Last-Event-ID. A separate /api/auth handler starts a temporary loopback OAuth listener. A new connection invalidates prior client consent. The server guards against concurrent ownership via an exclusive SQLite lock.

The database lives outside Git. Feature modules create additional tables lazily. Only the core schema currently uses numbered migrations. A workspace refresh transfers all local message rows to the client. This limits scalability. Query pagination is a follow-up. Workflow status uses polling. Replay reconstructs a selected event prefix locally. The provider adapter is text-only and reports available usage. It does not implement a generic tool or native file API.

## Workflow authoring

The [Agent Canvas](CANVAS.md) uses a single project and route specific draft. The dependency arrays on the agents are the source of truth. The editor projects visible cables from them, bundling external handoffs when a frame collapses. Drag previews stay in the surface until pointer release. Pure graph operations reject invalid edits before committing an undo step. A stable topological sort projects the draft into the existing workflow contract for review and execution.

The React Flow editor lives in `src/ui/canvas`. The application header hosts its actions. `Agents.tsx` retains the existing project file checks, explicit confirmation, planner, history and run controls. `Graph.tsx` continues to reconstruct run events independently. Browser storage holds a versioned draft, library and viewport for each project and route. Editor geometry and library data never enter the run tables. No database migration or additional provider is required.

## Target design from Phase 0

The following is the design baseline. Conceptual routes, schemas, alternative providers, optional audits, budget reservations and deployment extensions below are proposals where they differ from the implementation above. Current owner scope excludes all live providers except the ChatGPT plan.


One Next.js App Router project runs on the Node runtime at 127.0.0.1. Route handlers call in-process TypeScript services. SQLite owns durable state. Local files hold immutable blobs. No hosted database, separate queue service or background daemon is required. Work runs while Atlas is open.

## Boundaries

| Proposed path | Responsibility and interface |
|---|---|
| src/app, src/ui | React, Tailwind, shadcn/ui and Lucide. Zustand holds transient selection, scroll and stream state. Render sanitized Markdown, code, tables and LaTeX. |
| src/contracts | Lead-owned versioned request, event, capability and error schemas validated at boundaries. No SDK objects in UI. |
| src/server/db | Drizzle migrations, typed repositories, foreign keys, WAL, short writes and FTS5. One local data root outside checkout and web root. |
| src/server/chat | Project and conversation commands, ancestry, run lifecycle, transcript and navigation queries. |
| src/server/context | Pure selection from authorized inputs, budget and versioned evidence. Separate diagnostic runner and checkpoint validation. |
| src/server/providers | Server-only mock, ChatGPT plan, OpenAI API and Claude API connections. Each adapter maps SDK events and errors. |
| src/server/knowledge | Versioned blob storage, extraction, provenance, scoped indexing and retrieval. |
| src/server/agents | Bounded scheduler, tool authorization, handoffs and durable event journal. |
| src/server/analytics | Read-only usage and activity projections grouped by project, route, model and purpose. |

Desktop layout prioritizes chat. Left navigation and right timeline/reference panels resize and collapse independently. Chat, Files and Agents share a project selector. Keep model, attachments, context, health, agent status and stop controls near the composer. Support light/dark themes, keyboard alternatives to hover and context menus, visible focus and reduced motion.

## First turn and shared contracts

1. Settings exposes connection status and capabilities only. An adapter offers connect, status, disconnect, listModels, capabilities, stream and cancel. Model metadata includes supported inputs, tools, streaming, output and context limits, usage fidelity and cancellation. Reject unsupported options before dispatch.
2. Preview assembles an ordered manifest with source versions, excerpts, token estimates, output reserve, destination and billing mode. Confirm against a digest of that payload and route. Invalidate on material changes. No network request for a mock.
3. POST /api/runs accepts project, conversation, branch, expected head, user input, selection IDs, connection, model, limits, preview digest and idempotency key. Validate membership, consent, capabilities and budget. Atomically persist user turn, snapshot, request and budget reservation. A stale head requires refresh. A duplicate key returns the existing run.
4. Server reconstructs input from the snapshot. Pass explicit credentials, model, ordered messages, allowed files/tools, output cap and abort signal. Normalize text deltas, tool requests, usage, completion and typed failures. Keep provider session IDs optional. Changing model reassembles the same Atlas lineage under new constraints.
5. GET /api/runs/{id}/events streams SSE records with run ID, increasing sequence, time, kind and payload. Persist small batches before publishing. Resume after Last-Event-ID and deduplicate by sequence. The durable journal supports polling after reconnect. Never start inference on reconnect.
6. POST /api/runs/{id}/cancel signals abort. Finalize exactly once as completed, cancelled, failed or interrupted, saving partial content separately from successful context and reconciling usage. A stop may still incur charges. Mark abandoned runs interrupted on restart. Never replay a possibly billed request automatically.

## Logical schema

Use stable opaque IDs and timestamps, explicit migrations, indexed foreign keys and project-scoped composite constraints. Names below describe relations, pending implementation.

| Group | Relations and invariants |
|---|---|
| Scope | projects, project_settings, app_settings, conversations(project), provider_connections(credential handle only). Moving a conversation previews attached references and requires explicit resolution of cross-project access. Reindex atomically. |
| History | messages(conversation, role, body), message_edges(child, parent), branches(conversation, origin, head, excerpt range), bookmarks(message, label), pinned_references(message), context_selections. One primary parent per child, immutable finalized content, same conversation, no cycles. |
| Evidence | files(project), file_versions(file, hash, path), chunks(version, locator), source_references, knowledge_entries, decisions, artifacts. Use typed join tables to link sources to messages, findings and snapshots. FTS indexes are rebuildable. |
| Requests | model_requests(connection, model, snapshot, purpose, route, status), run_events(request, sequence), usage_records(request, units, fidelity, price version), budget_reservations. Unique request key within project. |
| Context | context_snapshots(branch, head, policy version), snapshot_items(snapshot, ordinal, source, excerpt, tokens), compaction_checkpoints(before, after, validation), fact_versions, canary_tests, diagnostic_results. |
| Agents | agent_definitions(project), workflows, agent_runs(workflow, definition, snapshot), agent_dependencies(upstream, downstream), agent_events(workflow, sequence, run), handoffs and file_access. Unique sequence per workflow. |

### History and navigation

Branching writes a new head pointer. Edit or regenerate from the predecessor, preserving the old path. Excerpt forks store offsets and quote. Promotion or summary merge appends a new attributed message to the destination with source links, leaving parentage unchanged. Archive branches without pruning. Bookmarks navigate, pins keep text visible, explicit selections affect input. Window the transcript and custom SVG timeline over an indexed ancestry projection. Pair exchanges visually while retaining individual IDs for scroll sync, preview, zoom and checkpoints. Import supported exports through preview, validation and deduplication.

### Context and knowledge

Filter by project and agent grants before ranking. Excluded items never enter retrieval. Resolve explicit external references individually. Reserve output and protocol overhead, fit the current user message exactly once (including after model switches), instructions, objective, always-included and manually selected evidence first. Block overflow with actionable choices. Fill remaining space with recent turns, decisions, validated summaries, relevant history and FTS excerpts. Deduplicate and use deterministic tie breaks. Inspect exactly the Atlas-supplied input, including estimates and provenance. Provider-internal prompts are outside Atlas visibility.

Health states use measured pressure and risk signals such as repetition, drift and contradictions. Run optional budgeted canaries on isolated copies against reviewed, versioned facts, withholding answer keys. Separate diagnostic costs and records from chat. Optional independent audits account for superseded decisions. Compaction rebuilds from originals, preserving objectives, constraints, tasks, decisions, rationale, citations and recent turns. Validate coverage, references and fit before atomically switching the active snapshot if the head is unchanged. Keep the prior pointer on failure. Offer diff, restore, manual refresh, automatic, confirm and disabled modes with cooldown. Restore changes context only.

### Execution and safety

Manual and automatic delegation share one validated dependency DAG. Bound depth, fan-out, concurrency, time, attempts and total token/spend reservations. Isolate each run with a file allowlist, objective and explicit findings handoffs carrying citations. Require approval for side effects. Persist observable events before React Flow projects objectives, agents, accesses, sources and outputs. Replay by sequence without executing tools. Reruns create linked runs. Pause only where supported.

Validate Host and Origin, use a local session, same-site cookies and CSRF checks. Require authorization on reads including streams. Keep OAuth callbacks narrow and state-bound. Prefer OS keychain, otherwise session memory. Redact credentials from errors, logs and exports. Disable optional telemetry. Treat imports, model output and web content as data. Bound parser time and size, verify type, prevent traversal, block unsafe fetch destinations and isolate expensive parsing from request handlers. Never grant tools through document text.

Back up a consistent SQLite snapshot plus referenced immutable blobs and checksums while preventing collection. Export a scoped project manifest with schema version and no secrets. Restore into staging, validate paths, hashes, schema and references before switching roots. Keep prior data for rollback and require reconnection.
