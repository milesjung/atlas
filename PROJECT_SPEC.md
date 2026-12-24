# Project: Atlas — Personal AI Workspace

## 1. Product vision

Build a locally hosted, single-user AI workspace that provides a unified interface for interacting with multiple LLM providers, managing knowledge-intensive projects, orchestrating subagents, navigating branching conversations and intelligently managing model context.

This is a personal productivity application for consulting, academic research, software development and general knowledge work.

The application should feel like a combination of ChatGPT, Linear, Notion and a Git commit graph.

The fundamental architectural principle is the separation of:

1. Persistent conversation history
2. Active model context
3. Project-level knowledge
4. Agent-specific working memory
5. User-facing navigation

These must be independently managed.

The application should remain lightweight, responsive, visually minimal and extensible.

---

## 2. Engineering and subagent protocol

Act as the lead engineer and project orchestrator. Use subagents proactively to parallelize independent workstreams, preserve context and improve implementation quality.

### 2.1 Agent responsibilities

Create specialized subagents as needed for the following responsibilities.

| Agent | Responsibility |
|---|---|
| Architecture | System design, interfaces, data models, dependencies |
| Frontend | Application shell, components, interactions, styling |
| Backend | Database, persistence, APIs, streaming, file management |
| Provider integration | Authentication, model adapters, usage accounting |
| Context engineering | Context assembly, retrieval, compaction, diagnostics |
| Agent orchestration | Agent execution, event logging, workflow visualization |
| QA | Automated tests, integration testing, regression detection |
| Design review | Visual consistency, usability, accessibility |

These are logical responsibilities. Allocate agents according to available concurrency and task complexity.

Do not spawn every agent simultaneously by default.

### 2.2 Delegation rules

Before implementation:

- Inspect the repository and available environment.
- Establish the architecture and module boundaries.
- Identify dependencies between workstreams.
- Define shared interfaces before parallel implementation.
- Create a phased implementation roadmap.

For each delegated task, provide:

- Objective
- Relevant project context
- Required inputs
- Expected deliverables
- Files or directories owned
- Dependencies
- Acceptance criteria
- Testing requirements

Each agent should operate with the minimum necessary context.

Avoid overlapping file ownership. Shared interfaces and configuration changes should be coordinated by the lead engineer.

Use parallel execution for independent tasks and sequential execution for dependent tasks.

The lead engineer is responsible for integration, architectural consistency and resolving conflicts.

### 2.3 Subagent reporting

Each subagent must return a concise structured report containing:

- Work completed
- Files created or modified
- Architectural decisions
- Tests performed and results
- Outstanding issues
- Dependencies and recommended next steps

Avoid returning unnecessary implementation transcripts or large code dumps to the lead agent.

Use persistent documentation and file references to transfer detailed information.

### 2.4 Persistent engineering memory

Create and maintain:

- AGENTS.md — Agent operating instructions
- README.md — Setup and usage
- docs/ARCHITECTURE.md — System architecture
- docs/ROADMAP.md — Implementation phases and status
- docs/DECISIONS.md — Architectural decision log
- docs/CONTEXT.md — Current development state
- docs/TESTING.md — Testing procedures and results

Update these documents at meaningful milestones.

Before context compaction or a new development session, preserve:

- Current objectives
- Completed functionality
- Important design decisions
- Known issues
- Active dependencies
- Next implementation steps

Do not repeatedly load the entire repository into context.

### 2.5 Quality assurance

At the completion of each phase:

1. Run relevant automated tests.
2. Run type checking and linting.
3. Verify the application builds.
4. Test the affected user flows.
5. Use an independent review agent for substantial changes.
6. Resolve identified regressions.
7. Update project documentation.

Do not consider a feature complete solely because its UI exists.

Avoid unnecessary abstractions, premature optimization and excessive dependencies.

---

## 3. Technical architecture

Use the following default stack unless repository inspection reveals a compelling reason to change it.

### Frontend

- Next.js
- React
- TypeScript
- Tailwind CSS
- shadcn/ui
- Lucide icons
- React Flow for agent visualization
- Custom SVG for conversation timelines
- Zustand for lightweight client state
- Markdown, syntax highlighting and LaTeX rendering

### Backend

- Node.js / TypeScript
- SQLite
- Drizzle ORM
- Local filesystem storage
- Server-sent events for streaming
- Provider-specific SDKs and adapters
- SQLite full-text search
- Optional vector retrieval when justified

### Hosting

- Localhost by default
- Single-user architecture
- Persistent local database
- Optional future desktop packaging through Electron or Tauri
- Optional future remote deployment

Keep the application modular enough to support alternative providers, databases and deployment environments.

---

## 4. Model integration and authentication

The preferred experience is connecting my existing ChatGPT and Claude accounts so that eligible inference requests consume my existing subscription allowances.

Before implementing integrations, research and verify current official documentation for:

- OpenAI Sign in with ChatGPT
- ChatGPT plan usage for local and open-source applications
- Codex app-server integration
- Anthropic Claude Agent SDK
- Claude Code subscription authentication
- Provider API authentication and billing

Prioritize officially supported subscription-based integration wherever eligible.

If subscription integration is unavailable for a provider, implement an optional API-key fallback and clearly communicate the billing implications.

Do not silently switch from subscription usage to paid API usage.

Do not use browser scraping, extracted session cookies, unofficial authentication flows or unsupported API endpoints.

Never expose credentials to frontend code or commit secrets to Git.

### Provider interface

Create a unified provider abstraction supporting:

- Authentication
- Model discovery
- Streaming responses
- Conversation generation
- Tool calling
- File inputs
- Token accounting
- Context limits
- Usage reporting
- Cancellation
- Error handling
- Provider-specific capabilities

Allow model switching within an existing conversation.

Store conversation history independently of providers and reconstruct appropriate context when switching models.

Do not assume that account authentication grants access to native ChatGPT or Claude conversation history.

Provide an import mechanism for supported conversation exports.

Include a mock provider for development and automated testing.

---

## 5. Design system and application layout

Design a polished, restrained, desktop-first interface.

Visual references:

- Linear
- ChatGPT
- Notion
- Raycast
- GitHub's commit history

Design principles:

- Neutral monochromatic palette
- Subtle borders
- Minimal shadows
- Generous whitespace
- Precise typography
- Compact information density
- Restrained accent colors
- Subtle motion
- Light and dark modes
- Keyboard-first navigation
- Collapsible and resizable sidebars

Avoid decorative gradients, excessive cards, oversized headings, unnecessary dashboards and generic AI-generated visual styling.

Prioritize the conversation itself.

### Application structure

LEFT SIDEBAR

- New chat
- Search
- Projects
- Recent conversations
- Bookmarks
- Analytics
- Settings

MAIN WORKSPACE

Each project contains three tabs:

1. Chat
2. Files
3. Agents

RIGHT SIDEBAR

- Conversation timeline
- Branches
- Bookmarks
- Pinned references
- Optional context inspector

BOTTOM COMPOSER

- Message input
- Model selector
- File attachment
- Context selector
- Context health indicator
- Active agent indicator
- Send and stop controls

All sidebars should be independently collapsible.

---

## 6. Project management

Support creating, editing, archiving and deleting projects.

Each project should maintain its own:

- Instructions
- Conversations
- Files
- Generated artifacts
- Research sources
- Bookmarks
- Persistent knowledge
- Decisions
- Agent workflows
- Usage analytics
- Context settings

Allow conversations to be moved between projects.

Provide global and project-specific search.

Support project-level defaults for models, context management and agent behavior.

Keep unrelated projects isolated unless the user explicitly references information across projects.

---

## 7. Chat functionality

Implement a complete conversational interface supporting:

- Streaming responses
- Markdown
- Tables
- Code blocks
- Mathematical notation
- Copying
- Editing
- Regenerating
- Retrying
- Stopping generation
- File attachments
- Message-level model selection
- Conversation renaming
- Automatic titles
- Search
- Persistent history

Support referencing previous messages through a message picker or contextual action.

Editing or regenerating earlier messages should preserve the original conversation through branching.

Every message should have a stable, unique identifier.

---

## 8. Branching conversation timeline

This is a flagship feature.

Implement a slim vertical conversation timeline on the right side of the chat interface, visually inspired by Git commit graphs.

Every conversation exchange should be represented by a node along a vertical line.

### Node types

- Ordinary exchange
- Currently visible exchange
- Bookmarked response
- Branch origin
- Context compaction checkpoint
- Agent execution checkpoint

### Interactions

- Hover to preview an exchange.
- Click to scroll directly to the associated message.
- Highlight the current reading position.
- Right-click for contextual actions.
- Zoom or collapse long conversation histories.
- Display bookmarked nodes more prominently.
- Automatically synchronize timeline position with scrolling.

### Branching

Allow users to branch from any message or selected excerpt.

A branch inherits relevant history up to its origin.

Subsequent branch messages should remain isolated from the main thread unless explicitly merged.

Support:

- Creating side conversations
- Naming branches
- Switching between branches
- Returning to the original message
- Promoting individual responses
- Merging summarized findings
- Archiving branches

Represent conversations as a tree or directed acyclic graph using stable parent-child message relationships.

Avoid duplicating the entire preceding conversation when creating a branch.

### Bookmarks and pinning

Distinguish between three separate actions:

1. Bookmark — save a navigation reference.
2. Pin — keep a response visually accessible.
3. Include in context — supply the response to the model.

Allow pinned responses to appear in a persistent, collapsible reference panel alongside the conversation.

Users should be able to keep a general outline visible while continuing to ask questions elsewhere in the thread.

Support custom bookmark names and optional automatic labels.

---

## 9. File bank and knowledge management

The Files tab should provide a project-level repository for:

- Uploaded documents
- PDFs
- Spreadsheets
- Images
- Text files
- Generated artifacts
- Web sources
- Research notes

Support:

- File previews
- Search
- Folders or tags
- Metadata
- Source provenance
- Version history where practical
- Referencing files in chat
- Viewing which agents accessed each file

### Explicit context controls

Each file or knowledge item should have a context inclusion state:

- Always included
- Automatically retrieved
- Manually selected
- Excluded

Provide a context inspector that displays exactly what information the application is supplying to the model.

Show:

- Project instructions
- Relevant file excerpts
- Retrieved knowledge
- Pinned context
- Conversation summaries
- Recent exchanges
- Estimated token contribution per component

Do not automatically include every project file in every request.

Prefer retrieving relevant excerpts while preserving access to original documents.

---

## 10. Multi-agent orchestration

Build a project-level system that allows users to delegate knowledge work to specialized agents.

Example workflows include:

- Competitive intelligence
- Market sizing
- Interview analysis
- Literature reviews
- Fact-checking
- Product strategy
- Independent critique
- Research synthesis

Each agent should have:

- Unique identifier
- Name
- Role
- Assigned objective
- Model
- Instructions
- Context window
- Accessible files
- Dependencies
- Execution status
- Token budget
- Outputs
- Activity history

Support both:

1. Manual agent creation and assignment.
2. Automatic delegation by an orchestrator.

Allow users to select different models for different agents when supported.

Agent contexts should be isolated by default.

Agents should exchange structured findings and source references through explicit handoffs.

Implement concurrency limits, cancellation, timeouts, retry policies and configurable resource budgets.

Prevent uncontrolled recursive agent spawning.

---

## 11. Agent workflow visualization

Use React Flow to build an interactive node-based visualization of agent activity.

Represent the following as nodes:

- User objectives
- Orchestrators
- Individual agents
- Files
- Web sources
- Intermediate deliverables
- Final outputs

Represent the following as directed edges:

- Task delegation
- Information retrieval
- File access
- Agent communication
- Dependencies
- Output generation
- Review and feedback

The graph should update as execution events occur.

### Agent inspector

Clicking a node should display:

- Assigned task
- Instructions
- Model
- Current status
- Context supplied
- Files accessed
- Tools invoked
- Search queries
- Sources retrieved
- Messages exchanged
- Generated outputs
- Token consumption
- Elapsed time
- Errors and retries

Support:

- Zooming
- Panning
- Automatic layout
- Collapsible groups
- Filtering
- Historical replay
- Pausing or cancelling supported tasks
- Rerunning individual workflows

Build the graph from a persistent event log.

Only display observable actions and recorded information. Do not fabricate hidden model reasoning or internal activity.

---

## 12. Context management engine

This is a core architectural component.

Maintain separate representations of:

A. Full historical conversation
B. Active model context
C. Persistent project knowledge
D. Compacted historical summaries

The full conversation must remain available to the user regardless of context compaction.

Build a context assembly engine that determines what gets sent to the model on every request.

Consider:

- Project instructions
- Current objective
- Explicitly selected information
- Recent conversation history
- Relevant historical exchanges
- Retrieved document excerpts
- Established decisions
- Previous summaries
- Available model context
- Reserved output capacity

Support configurable context budgets.

Log the context composition for each model request.

Where exact provider usage is unavailable, clearly label estimates.

---

## 13. Context rot detection

Implement a background context health monitoring system.

The goal is to detect potential deterioration in model performance without requiring manual token tracking.

### Layer 1 — Passive monitoring

Track:

- Active token consumption
- Context utilization
- Conversation length
- Topic changes
- Repetition
- Redundancy
- Accumulated file context
- Contradictions
- Distance from established objectives

Treat these as risk indicators, not definitive proof of degradation.

### Layer 2 — Active canary tests

Maintain a small, versioned set of project-specific reference facts, constraints and decisions extracted from conversations.

Allow users to review, edit and invalidate these reference facts.

Periodically run isolated diagnostic requests using a copy of the active assembled context.

Test:

- Factual recall
- Constraint retention
- Multi-step reasoning
- Decision consistency
- Source attribution
- Application of earlier instructions

Avoid exposing expected answers in diagnostic questions.

Compare responses against validated reference information.

Do not inject diagnostic messages into the visible conversation or persist them as ordinary conversation history.

Make testing adaptive and configurable to minimize unnecessary token consumption.

Track diagnostic costs separately.

### Layer 3 — Independent auditing

Optionally use a smaller independent model to identify:

- Contradictions
- Forgotten constraints
- Unsupported conclusions
- Repeated work
- Previously rejected recommendations

Distinguish genuine inconsistencies from legitimate changes in project direction.

### Health indicator

Display a subtle badge with states such as:

- Stable
- Monitor
- Refresh recommended
- Refreshing

Clicking it opens detailed diagnostics.

Display actual recorded metrics wherever possible.

Do not invent a scientifically precise context health percentage without empirical validation.

---

## 14. Automatic context repackaging

Implement transparent, reversible context compaction.

The user should experience one continuous conversation even after multiple context refreshes.

When configured thresholds or diagnostic results indicate potential degradation:

1. Identify the current objective.
2. Extract important facts and constraints.
3. Preserve outstanding tasks.
4. Preserve decisions and their rationale.
5. Retain source references.
6. Summarize relevant historical exchanges.
7. Preserve recent conversation turns.
8. Reconstruct the active context.
9. Validate the reconstructed context.
10. Save a versioned checkpoint.

Display a subtle inline notification such as:

"Context refreshed · 84,200 → 14,600 tokens
12 decisions retained · View changes · Restore"

The numbers must reflect actual measurements or clearly labeled estimates.

### Requirements

- Never delete original messages during compaction.
- Preserve all bookmarks and branches.
- Maintain original source references.
- Allow users to inspect each summary.
- Allow users to restore previous context versions.
- Allow manual compaction.
- Support automatic, confirmation-required and disabled modes.
- Prevent repeated unnecessary compactions.
- Fall back to the previous context if validation fails.

Users must be able to reference any historical message after compaction and return it to active context.

Avoid repeatedly summarizing summaries when original evidence is available.

---

## 15. Analytics

Create a lightweight project analytics view.

Track:

### Usage
- Requests
- Input and output tokens
- Cached tokens where available
- Model distribution
- Estimated API expenditure
- Subscription versus API usage

### Context
- Current context utilization
- Historical context size
- Compression ratios
- Compaction frequency
- Canary results
- Constraint violations

### Agents
- Active agents
- Execution time
- Completion rates
- Tokens consumed
- Files accessed
- Failed tasks

### Knowledge
- Documents indexed
- Sources referenced
- Bookmarks
- Branches
- Decisions recorded

Keep detailed analytics accessible through an inspector or dedicated dashboard rather than cluttering the main chat.

---

## 16. Data model

Design a normalized database schema covering:

- Projects
- Conversations
- Messages
- Message relationships
- Branches
- Bookmarks
- Pinned references
- Files
- File versions
- Source references
- Knowledge entries
- Decisions
- Provider connections
- Model requests
- Usage records
- Context snapshots
- Compaction checkpoints
- Canary tests
- Diagnostic results
- Agent definitions
- Agent runs
- Agent events
- Agent dependencies
- Artifacts
- Application settings

Use stable IDs and timestamps.

Use database migrations.

Make conversation history and agent execution history recoverable after application restarts.

Support project export, backup and restoration.

---

## 17. Security and privacy

- Bind the local server to loopback by default.
- Keep credentials server-side.
- Use secure operating system credential storage where available.
- Never store raw credentials in conversation logs.
- Protect local endpoints against unauthorized cross-origin requests.
- Require explicit user authorization for external side effects.
- Treat uploaded documents and web content as untrusted data.
- Prevent document-based prompt injection from overriding system permissions.
- Provide configurable model and agent spending limits.
- Avoid unnecessary external telemetry.
- Make it clear when local information is being transmitted to a model provider.

---

## 18. Implementation roadmap

Build vertically in working, independently testable phases.

### Phase 0 — Planning and feasibility

- Inspect the development environment.
- Verify current provider authentication options.
- Establish subscription integration feasibility.
- Define architecture and module boundaries.
- Initialize engineering documentation.
- Create a prioritized implementation plan.

### Phase 1 — Functional foundation

- Application shell
- Local database
- Project creation
- Provider integration
- Streaming chat
- Persistent conversations
- Model switching
- Authentication settings

### Phase 2 — Conversation navigation

- Message timeline
- Bookmarks
- Pinned references
- Branching
- Branch merging
- Global search

### Phase 3 — Knowledge management

- File bank
- Document ingestion
- Source references
- Context selection
- Context inspector

### Phase 4 — Context intelligence

- Token accounting
- Context assembly
- Manual compaction
- Versioned context snapshots
- Automatic repackaging
- Canary testing
- Context diagnostics

### Phase 5 — Multi-agent infrastructure

- Agent definitions
- Orchestration
- Isolated contexts
- Structured handoffs
- Event logging
- Execution budgets

### Phase 6 — Workflow visualization

- Interactive agent graph
- Agent inspector
- Source dependencies
- Execution controls
- Historical replay

### Phase 7 — Refinement

- Analytics
- Performance optimization
- Accessibility
- Keyboard shortcuts
- Backup and restoration
- UI polish
- Comprehensive testing
- Optional desktop packaging

---

## 19. Acceptance criteria

The finished application should allow me to:

1. Start the application locally using a simple documented command.
2. Connect supported model providers.
3. Understand exactly how each model request is billed.
4. Create independent projects.
5. Switch models within a conversation.
6. Upload and reference project files.
7. Navigate thousands of historical messages efficiently.
8. Bookmark and pin important responses.
9. Create isolated side conversations.
10. Merge selected branch findings into the main thread.
11. Inspect the context supplied to models.
12. Detect potential context degradation.
13. Compact context without losing visible conversation history.
14. Restore previous context snapshots.
15. Delegate work to independent agents.
16. Visualize information flow between agents and sources.
17. Inspect usage and project analytics.
18. Close and reopen the application without losing work.

---

## 20. Execution instructions

Begin with Phase 0.

Use subagents for independent research and implementation tasks.

Produce a concise architecture proposal, identify verified provider integration constraints and establish the project documentation.

Then proceed autonomously through implementation in dependency order.

Prioritize a functional end-to-end application early.

Do not spend excessive time planning without implementing.

Do not substitute decorative mockups for working functionality.

Do not fabricate successful integrations, usage metrics or test results.

When encountering an unavailable external dependency, document the limitation, implement a clean interface or clearly labeled development fallback, and continue independent work.

Ask me questions only when a consequential product decision, credential, financial commitment or genuinely blocking ambiguity requires my involvement.

Use your engineering judgment for routine implementation decisions.

Maintain a running record of progress so development can continue across sessions without losing important context.
