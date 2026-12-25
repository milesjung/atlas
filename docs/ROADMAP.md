# Implementation roadmap

Owner approved Phase 0 and all phases with ChatGPT as sole live provider. The local build spans Phases 1–7. Live sign-in and inference remain unverified. The matrix describes targets. See current status below. Each row ends with a working user journey and the [phase checks](TESTING.md). AC numbers refer to PROJECT_SPEC.md §19.

| Phase | Prerequisite | Deliverable and exit demonstration | AC |
|---|---|---|---|
| 0 · Planning | Source and environment | Review contracts, provider evidence, test strategy and sequence with owner | Planning |
| 1 · Foundation | Approval | Start locally, manage isolated projects and defaults, stream, stop, retry and reopen rich chat. Switch models in one thread. Show connection and billing settings, exercise eligible real routes with consent and report any unverified routes. | 1–5, 18 |
| 2 · Navigation | Stable history and head transactions | Fork on edit, regenerate or excerpt. Name, switch, archive, return, promote and merge. Navigate thousands of exchanges by SVG timeline, bookmarks, pins, message picker and global or scoped search. Validate moves and conversation imports. | 7–10 |
| 3 · Knowledge | Scope, lineage and search | Ingest and preview versioned documents, images, spreadsheets, notes, web references and artifacts. Organize and cite excerpts. Verify all four inclusion modes in inspector. | 6, 11 |
| 4 · Context intelligence | Provenance and snapshots | Reconcile tokens, inspect pressure signals, manually compact and restore. Then add validated automatic refresh, reviewed facts, adaptive canaries and optional independent audits. Demonstrate failed validation rollback. | 11–14 |
| 5 · Agents | Budget and scope controls | Run manual then automatic bounded workflows with different models, private inputs, explicit cited handoffs, cancellation, timeout, retry and durable events. | 15, 18 |
| 6 · Workflow view | Stable event schema and replay fixtures | Inspect live and historical React Flow graphs, group, filter, auto-layout, zoom, pause where supported, cancel and rerun. Trace a finding to its file and agent. | 16 |
| 7 · Refinement | End-to-end flows | Reconcile usage, context, knowledge and agent analytics. Restore a backup on a clean data root. Complete accessibility, shortcuts, performance, polish and regression pass. Desktop packaging optional. | 17–18, repeat 1–16 |

## Implementation status · 2026-12-25

| Phase | Implemented | Remaining verification or scope |
|---|---|---|
| 1 | Local shell, projects, sign-in adapter, model choice, chat, server restart recovery | Owner-authorized live grant, real model switching and billing checks. Project-level default models are pending. |
| 2 | Branch navigation, saved references, merges, 10,000-message search fixture and selected-path import | Full-history browser performance benchmark and broader export formats |
| 3 | File bank, source metadata, text excerpts and previews | OCR and full native document rendering are outside this pass. File access is inspected in the workflow log. |
| 4 | Budget, estimates, ordered context, local checkpoint restoration, passive signals and reviewed recall checks | Independent audits, semantic contradiction detection and richer reasoning evaluation |
| 5 | Explicit agent DAGs, automatic three-agent template, grants, handoffs and execution controls | Dynamic model-planned delegation and live account tests |
| 6 | Graph, node inspector, filters, replay and controls | Collapsible subgraphs and new types of external tools |
| 7 | Project analytics, keyboard shortcuts, scoped backups, restore and regression coverage | Full accessibility and performance audits, broader accounting and optional packaging |

## Original Phase 1 order

1. Lead establishes package lock, loopback configuration, migration baseline, shared schemas, fixture set and test commands. Prove the Node driver, migrations and production SSE lifecycle early.
2. Parallelize the independent lanes below. Integrate mock project → streamed turn → restart before real inference. Include titles, rename, copy, tables, math, code and message-level model choice. Automatic titles start locally.
3. Verify ChatGPT plan registration and grant first. Add optional API connections independently. Test refusal, quota and billing transparency before live smoke checks. Keep a blocked integration visibly unavailable and record the missing evidence.
4. Lead integrates and assigns independent QA and design review. Resolve findings, update handoff and mark only verified acceptance criteria.

| Owner | Exclusive area | Depends on |
|---|---|---|
| Lead | contracts, configuration, migrations, route wiring | Owner approval and spec |
| Backend | server/db repositories, server/chat | Schema and event contract |
| Frontend | ui and application views | Mock event fixtures, command and error schemas |
| Provider | server/providers | Capability, secure storage and billing contracts |
| QA | tests/integration and tests/e2e | Fixtures first, integrated app for execution |
| Knowledge | server/knowledge | Project access and source IDs |
| Context | server/context | Initial snapshot contract in Phase 1, retrieval for advanced selection |
| Orchestration | server/agents | Authorized snapshots, ledger and tools |
| Visualization | ui/workflows | Recorded event fixtures, scheduler for live controls |
| Design review | Read-only review | Working flows at each phase |

Paths are relative to src except tests and root configuration. Assign limited concurrent slots by readiness. Sequence changes to shared paths through the lead. Analytics collection begins with the first request. Accessibility and restart checks begin with the first working UI.
