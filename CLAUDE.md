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

npm run install-command          # install /telegramify into ~/.claude/commands
npm run telegramify -- --dry-run # adopt the current terminal session into a topic
npm run codexify -- --dry-run    # same for a Codex thread
npm run launch -- --dry-run --prompt "…"  # queue a session from a script or cron job
```

## Rules

- **The agent speaks for itself.** Everything the user reads comes from the
  agent calling `mcp__tg__send`; the transcript is never relayed. Don't add
  "🔧 Bash"-style activity posts — tool calls belong in the live status line,
  which is one bot-owned message per turn, edited in place.
  The transcript quoted under a voice or video note is bot-owned too: it shows
  the user what speech-to-text heard before the agent answers.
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
  The idle timeout waits while Claude still has background tasks: each one
  reports back by starting a turn, and a CLI whose stdin is closed runs that
  turn with no way to reach `mcp__tg__send`.
  Codex's SDK has no steering API: input received mid-turn is consumed as the
  next turn, without interrupting the running one. Its subprocess is per-turn,
  but the same persisted thread id and in-memory topic object continue.
- **Callback queries are inbound too.** They're the one path that doesn't go
  through the message handler's gate, so every handler must check
  `ALLOWED_USER_ID` itself. A permission prompt must always settle — button,
  timeout, or session end — or the tool call waits forever.
- **Never await a button from inside a message handler.** Message handlers run
  on a per-topic queue (see `topicQueues` in `bot.ts`), so a slow one delays only its own
  topic, but a handler waiting on a button still stalls that topic's later messages. grammy's polling runs
  callback updates one at a time, so a handler that waits on a callback query blocks the
  update that would settle it — the launch flow detaches (`void launch(…)`) for
  exactly that reason. And a `callback_query:data` handler that doesn't own the
  callback must pass it on with `next()`, or the handler registered after it
  never sees anything.
- **Adoption binds, it doesn't copy.** `/telegramify` and `codexify` only write a topic row
  pointing at a session id that already exists on disk — never replay or import
  a transcript *into the session*. The agent's last reply is re-posted into the
  fresh topic so the handover reads, but that copy goes one way, to Telegram:
  nothing read out of the transcript is ever fed back in as a prompt. Only a
  finished answer qualifies — text at the tail of the turn, never the
  between-tools commentary, and never further back than the current turn.
  One session id belongs to at most one topic, or the terminal and
  the bot resume from the same file and clobber each other's tail. It also
  refuses to run unless `heartbeat.ts` says the bot is up: a topic nobody polls
  looks adopted and answers nothing.
- **Every inbound message is either read or answered.** `classify()` in
  `media.ts` gives each attachment kind one of three routes — an image block, a
  file saved to `data/inbox` and handed over as a path, or a description in
  words for the kinds with no file behind them. What it can't read gets a reply
  saying so; only Telegram's own service messages are dropped in silence. A
  message that vanishes is a session that never starts.
- **Never delete an agent session.** Cleanup deletes Telegram topics and their
  DB rows — nothing under `~/.claude/projects/` or `~/.codex/sessions/`. A transcript is the user's
  work, it long outlives the topic that happened to be pointed at it, and one
  cwd's folder holds every session for that project, terminal ones included:
  deleting it takes out history the bot never created. Sessions end
  (`endSession`) — they are never removed from disk. Same for `data/inbox`
  attachments the agent may still be holding a path to.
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
