# Atlas

Atlas is a local single-user workspace for ChatGPT conversations, research files and agent workflows. The only live provider is ChatGPT through [official plan authentication](https://developers.openai.com/siwc/token-sharing-open-source/sign-in). Atlas does not read API keys. It includes an explicit offline simulator for tests.

## Start

Use Node 24 and npm 11. From this checkout run

```sh
npm ci
npm run build
npm start
```

On macOS you can also [package a menu bar launcher](docs/DESKTOP.md) for the built checkout.

Open [127.0.0.1:3000](http://127.0.0.1:3000). For development use `npm run dev` instead of the build and start commands. Only one Atlas process can own a data directory. Choose another port with `npm start -- -p 3100`.

Open **Settings → Continue with ChatGPT**. Confirm your account, workspace and plan permission on OpenAI’s site. Return through the loopback callback. Choose an available OpenAI model and review the context before sending. A Plus subscription does not guarantee a particular grant, model or allowance. Your ChatGPT usage settings determine whether additional credits can be consumed. Review those settings before enabling workflows. Atlas has no separately billed API route.

Session credentials stay in server memory and expire. Sign in again after a restart or expiry. Disconnect clears local access. Revoke access in ChatGPT settings to remove the provider grant. Atlas does not download native conversation history. The sign-in flow has been tested with simulated responses. A live grant has not been verified.

## Work locally

- Create a project with the plus beside Projects. Edit instructions and choose a default ChatGPT model from the project menu. A missing default requires a new selection. Every conversation belongs to a project. Select a project to see its chats, then choose **New chat** inside that project or press ⌘/Ctrl Shift O. The shortcut retains your project across reloads. If the selected project becomes unavailable, choose another one before composing. Press ⌘/Ctrl K for search. Enter sends, Shift Enter inserts a line break.
- **Chat** supports branching, editing, retrying, copying and stopping. Use the timeline for previews, bookmarks, branch management and merges. A pin is a visual reference. The @ action selects a historical message for context.
- **Search** includes an importer for unzipped ChatGPT conversations.json arrays up to 32 MiB. Preview first. For ChatGPT exports, only visible text on each conversation’s current path is imported. Atlas also accepts JSON transcripts containing a messages array or JSON Lines with one user or assistant role and string content per record. Attachments, other branches and tool messages are skipped.
- **Files** accepts up to 8 MiB per upload. Text, CSV, PDF, Word and spreadsheet extraction run locally. English OCR runs on PDF pages without embedded text. For images, select OCR or supply a description. Check the text for errors. The document parser has a 30-second limit. Very long scans can time out. View PDFs with the browser’s viewer, inspect extracted spreadsheet rows, or download originals to review full formatting. Agent access shows observed workflow reads. Add notes or paste a web excerpt with its source. Attachments send text excerpts, not entire files. Manual and always-included items use up to 4,000 characters per item. Automatic retrieval selects up to five matching excerpts.
- **Context** previews what Atlas supplies. The health badge opens estimated usage, a project budget, refresh settings, checkpoints and diagnostic facts. Manual confirmation is the default. Automatic refresh uses local excerpts. Restore changes the active summary while keeping all messages. Recall checks use exact answers and require confirmation. For semantic review, choose a second available model, inspect the saved request and reply, and confirm the review. Findings include evidence from both. Each review can consume allowance and enabled credits. Up to three review attempts are allowed per project per rolling day. Deleting a chat deletes its review findings. Diagnostic and review usage counters stay with the project.
- **Agents** opens an empty [Agent Canvas](docs/CANVAS.md). Double-click to create an agent, drag an output to an input, or press / for commands. Run settings includes a separate planner. Drafting sends the objective and planning instructions only after confirmation. It assigns no files. Review the draft before authorizing execution. Review objectives, selected files, dependencies, model and budgets before execution. Pause prevents new work from starting. Cancellation cannot reverse usage. Replay, filtering and collapsing workflow groups are local. There is no autonomous browsing, system command execution or external tool access.
- **Analytics** separates chat, planner, review, diagnostic and agent requests. It distinguishes offline and plan attempts, reported usage and missing details. Unknown token counts and local estimates cannot determine your remaining plan allowance.
- For an offline walkthrough, enable **Settings → Developer tools → Use offline mock for testing**. Send “show formatting”. Reload to return to the normal connection path.

## Storage and recovery

The default data root is `~/.atlas`. Set `ATLAS_DATA_DIR` to override it. The SQLite database, snapshots, diagnostic records, workflow events and file blobs contain private plaintext. Protect this directory and copies of it. Keep it outside the repository. Removing a file from retrieval does not erase prior messages, snapshots or workflow records.

Stop Atlas before backup. Use absolute paths to new directories. To export a single project, append its project ID to the backup command. To find IDs, run `sqlite3 ~/.atlas/atlas.sqlite 'SELECT id,name FROM projects'` against the stopped default workspace.

```sh
node scripts/backup.mjs backup "$HOME/atlas-backup"
node scripts/backup.mjs restore "$HOME/atlas-backup" "$HOME/atlas-restored"
ATLAS_DATA_DIR="$HOME/atlas-restored" npm start
```

Only restore trusted Atlas backups. The tool validates hashes and references and refuses overwrites. It omits local login registration and credentials. Keep the old root until you have verified the restored workspace.

## Engineering

See the [product specification](PROJECT_SPEC.md), [agent instructions](AGENTS.md), [architecture](docs/ARCHITECTURE.md), [decisions](docs/DECISIONS.md), [roadmap](docs/ROADMAP.md), [tests](docs/TESTING.md) and [current handoff](docs/CONTEXT.md).
