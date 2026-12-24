# Atlas

A proposed local, single-user workspace for multi-model chat, branching research, project files and inspectable agent workflows.

**Phase 0 · awaiting owner review.** This checkout contains the [product specification](PROJECT_SPEC.md) and engineering plan. There is no application, package manifest or start command yet. No credentials are required for review.

## Review locally

From an existing checkout, run `git status` and open the documents below. For Phase 1, target Node 24 with npm and built-in SQLite FTS5. The proposed clean-checkout workflow is `npm ci` followed by `npm run dev` on loopback. Publish tested setup and data paths with that phase.

The first walkthrough will create a project, send a mock message, stop a stream, switch models and reopen the conversation. External inference will require an explicit connection and visible billing choice. Local storage does not imply local inference.

- [Architecture and contracts](docs/ARCHITECTURE.md)
- [Provider evidence and decision log](docs/DECISIONS.md)
- [Roadmap and work ownership](docs/ROADMAP.md)
- [Verification and acceptance](docs/TESTING.md)
- [Current handoff](docs/CONTEXT.md) and [agent instructions](AGENTS.md)
