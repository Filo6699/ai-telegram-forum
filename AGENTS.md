# AGENTS.md

Telegram forum ↔ Claude Code / Codex / Antigravity broker. One forum topic = one native agent session.
Read `README.md` for the user-facing picture; this file is the working contract.

## Layout

The source is organized by responsibility. See [docs/architecture.md](docs/architecture.md)
for dependency boundaries and where new features belong.

| Directory / entry point | Responsibility |
|---|---|
| `src/index.ts` | Stable bot entry point; imports application wiring |
| `src/codex-tg-server.ts` | Stable MCP subprocess entry point for running Codex sessions |
| `src/app/` | Bot routing, authentication, heartbeat, idle-topic sweep, launch-queue polling |
| `src/cli/` | Session adoption (`telegramify`, `codexify`), queued launches (`launch`), command installation |
| `src/sessions/` | Topic lifecycle, common agent contracts, factory, usage and limit types |
| `src/providers/claude/` | Claude SDK options, session runner, plan limits |
| `src/providers/codex/` | Codex session runner, app-server clients, MCP process, quota accounting |
| `src/providers/antigravity/` | `agy acp` (Agent Client Protocol) client, session runner, `agy usage` limits |
| `src/providers/openrouter/` | OpenRouter client, session loop, tools, append-only history |
| `src/telegram/` | Commands, pickers, permissions, attachments, rendering, agent send tool |
| `src/config/` | Environment loading, provider/model/effort settings and preset parsing |
| `src/storage/` | SQLite topic state and usage persistence |
| `src/transcription/` | Speech-to-text client for an OpenAI-compatible transcription API |
| `src/shared/` | Provider-independent formatting helpers |

## Commands

```bash
npm start          # run
npm run dev        # watch mode
npm run typecheck  # tsc --noEmit — must be clean before you commit
npm test           # all tests, in-memory database
node --test --import tsx --import ./test/setup-env.ts test/<name>.test.ts  # one file; db.ts refuses a real DB without the setup

npm run install-command          # install /telegramify for Claude and $telegramify for Codex
npm run telegramify -- --dry-run # adopt the current terminal session into a topic
npm run codexify -- --dry-run    # backwards-compatible Codex alias
npm run launch -- --dry-run --prompt "…"  # queue a session from a script or cron job
```

## Rules

- **Keep this repository focused on the Telegram ↔ AI bridge.** Add only code,
  assets, documentation, and tooling that directly support that bridge. If a
  requested change seems unrelated, ask the user how it serves the bridge
  before making it; do not add off-topic functionality on an assumption.
- **The agent speaks for itself.** Everything the user reads comes from the
  agent calling `mcp__tg__send` or a native user-input tool; the transcript is
  never relayed. Native questions are delivered immediately and bound to the
  Telegram message so a reply answers that exact question. Don't add
  unsolicited activity posts — tool calls belong in the live status line,
  which is one bot-owned message per turn, edited in place.
  The transcript quoted under a voice or video note is bot-owned too: it shows
  the user what speech-to-text heard before the agent answers. The explicit
  `/toolcalls` setting enables individual tool-call messages; `/progress`
  controls agent-authored progress updates.
- **Never post a partial thought.** One `send` call is one finished message.
  Assistant text is still buffered, but only as the fallback for a turn that
  ended without the agent ever calling `send` — losing a reply the session
  recorded is the bug this design exists to prevent. Errors always get posted,
  regardless of that fallback. One exception: a turn Claude Code started by
  itself while background tasks still run ends on a status line ("Waiting for
  the build"), so its text waits. It's posted only if the work winds down and
  the agent still hasn't sent anything.
- **A topic's session outlives its turns.** Claude's `TopicSession` feeds the SDK from an
  iterator that stays open, so an incoming message is delivered at the agent's
  next step — never interrupt a running turn to hand it over, and never add a
  queue in front of it. Anything that shuts a topic down (sweep, idle timeout)
  must go through `endSession`, or the child process is orphaned.
  Codex uses app-server `turn/steer` with `expectedTurnId` for mid-turn
  messages and replies to native async questions. Input that the server
  rejects because the turn ended stays queued for the next turn. Structured
  input requests receive a response on their original server request id.
  The topic owns one app-server connection shared by main and side turns.
  Async question bindings survive turns and restarts; pending server requests
  must settle on answer, timeout, cancellation, or connection shutdown.
- **Callback queries are inbound too.** They're the one path that doesn't go
  through the message handler's gate, so every handler must check
  `ALLOWED_USER_ID` itself. A permission prompt must always settle — button,
  timeout, or session end — or the tool call waits forever.
- **Never await a button from inside a message handler.** grammy's polling runs
  updates one at a time, so a handler that waits on a callback query blocks the
  update that would settle it — the launch flow detaches (`void launch(…)`) for
  exactly that reason. And a `callback_query:data` handler that doesn't own the
  callback must pass it on with `next()`, or the handler registered after it
  never sees anything.
- **Use native session handoff.** Claude `telegramify` binds the existing session.
  Codex `telegramify` creates a persistent native `thread/fork` by default and
  binds the new id, preserving the source id for idempotent repeat calls. Report
  explicitly that Telegram uses a fork and the original remains separate. Never
  manually copy, replay, or import a transcript. One session id belongs to at most
  one topic. The original Codex session is never resumed just to fork it. It also
  refuses to run unless `heartbeat.ts` says the bot is up: a topic nobody polls
  looks adopted and answers nothing.
- **Never delete an agent session.** Cleanup deletes Telegram topics and their
  DB rows — nothing under `~/.claude/projects/` or `~/.codex/sessions/`. A transcript is the user's
  work, it long outlives the topic that happened to be pointed at it, and one
  cwd's folder holds every session for that project, terminal ones included:
  deleting it takes out history the bot never created. Sessions end
  (`endSession`) — they are never removed from disk. Same for `data/inbox`
  attachments the agent may still be holding a path to. Provider transcripts
  are append-only.
- Keep it dependency-light and single-user. Don't add a runtime dependency or
  multi-user auth without discussing the design first.
- Don't touch `.env` or `data/` — both are git-ignored and hold real state.
- Every Telegram API call can fail; log and continue rather than crashing the
  bot process.

## Commit & push

After each feature (or fix) is implemented and `npm run typecheck` passes,
commit it and push to `origin` right away. One feature = one commit; don't let
finished work sit uncommitted in the working tree.

```bash
git add -A && git commit -m "<what changed>" && git push
```
