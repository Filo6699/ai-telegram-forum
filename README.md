# ai-telegram-forum

Run **Claude Code, Codex, Antigravity, or OpenRouter agents from Telegram**. Send a task to
General, and the bot creates a topic for it. Each topic keeps its own session,
conversation history, and working directory.

The bot runs on your computer or server. Agents can work on local projects,
run commands, and send files back to the chat. You can also continue an existing
Claude Code or Codex terminal session in Telegram. Access is limited to one
Telegram user.

<p>
  <img src="docs/screenshots/launcher.png" alt="An English demo task and the session preset picker in Materialgram" width="49%">
  <img src="docs/screenshots/session.png" alt="A session in Materialgram showing the task, Cancel button, usage summary, and agent's reply" width="49%">
</p>

A demo session in Telegram: adding and testing a health endpoint.

## Installation

### 1. Prepare the machine

You need Node.js 22 or later and credentials for at least one provider:

- **Claude Code:** install and sign in to the `claude` CLI.
- **Codex:** sign in with `codex login` (after installation, `npx codex login`
  uses the project's bundled CLI).
- **OpenRouter:** get an API key; no CLI login is needed.
- **Antigravity:** install Google's `agy` CLI and sign in once in a terminal
  (`agy`, or `agy acp --login`). The bot drives the official `agy acp` server
  (Agent Client Protocol) and uses whatever sign-in `agy` has: a Google account
  with an AI subscription, Gemini Enterprise, a Gemini API key, or Agent
  Platform. It never reads `agy`'s tokens or calls Google's APIs itself; plan
  limits come from `agy usage`. Google's Antigravity terms allow calling `agy`
  from other tools, and a violation affects only Antigravity access, not the
  Google account. Workarounds that pass Antigravity sign-in to other endpoints
  are a different matter and get accounts suspended; this bot uses none.

Run the bot as the same OS user that owns your CLI credentials and projects.

```bash
git clone https://github.com/Filo6699/ai-telegram-forum.git
cd ai-telegram-forum
npm install
cp .env.example .env
cp config.example.json config.json
```

### 2. Set up Telegram

1. Create a bot through [@BotFather](https://t.me/BotFather) with `/newbot`.
   Save its token.
2. In BotFather, use `/setprivacy` to disable privacy mode for the bot.
3. Create a group, enable **Topics**, and add the bot as an administrator with
   **Manage Topics** permission.
4. Send a message in **General**. Before starting the bot, open this URL with
   your token substituted:

   ```text
   https://api.telegram.org/bot<TOKEN>/getUpdates
   ```

   In the response, find your message and copy `message.chat.id` (the group ID,
   usually starting with `-100`) and `message.from.id` (your user ID).

General will be the launcher for new sessions. To use a separate launcher topic,
create one, send a message there, and use its `message.message_thread_id` as
`LAUNCHER_THREAD_ID` in `config.json`.

### 3. Configure and start

Edit `.env` with your credentials and local state paths:

```dotenv
BOT_TOKEN=your-bot-token
FORUM_CHAT_ID=-1001234567890
ALLOWED_USER_ID=123456789
OPENROUTER_API_KEY=
TRANSCRIPTION_API_KEY=
DB_PATH=./data/state.db
PID_PATH=./data/bot.pid
```

All other bot settings live in `config.json`. Set an existing project directory
and choose `claude`, `codex`, or `openrouter`:

```json
{
  "LAUNCHER_THREAD_ID": "General",
  "DEFAULT_CWD": "/absolute/path/to/your/project",
  "PROJECTS": {},
  "PROVIDER": "claude"
}
```

For OpenRouter, set `OPENROUTER_API_KEY` in `.env` and optionally
`OPENROUTER_MODEL` in `config.json`. See [`.env.example`](./.env.example) for
local values and [`config.example.json`](./config.example.json) for portable
settings. Omitted settings use built-in defaults; a missing config file uses
those defaults too. Unknown keys and invalid values fail at startup.

Both files are loaded from this checkout, including when adoption is invoked
from another project. Both are git-ignored. Copy `config.json` to another machine
to reuse your settings; adjust absolute project paths if its directory layout
differs. JSON objects and arrays are native values, without dotenv quoting.

For an existing installation that stores all settings in `.env`, migrate once
**before** creating `config.json`:

```bash
npm run migrate-config -- --dry-run
npm run migrate-config
```

Migration preserves your local values, moves the remaining settings to JSON,
and refuses to overwrite an existing `config.json`. The old `MODEL` setting
becomes `CLAUDE_MODEL`. Restart the bot after changing configuration.

```bash
npm start
```

Send a task in General, choose the model settings, and confirm. The bot creates
a topic where you can continue the conversation. If you leave the picker alone,
it starts with the defaults after a short wait.

Keep the bot running to receive messages. For an always-on setup, run `npm start`
under your process manager with this repository as its working directory.

## Using it

Send tasks in the launcher:

```text
fix the failing login test
@myrepo add a health endpoint
/srv/app explain how authentication works
```

The first uses `DEFAULT_CWD`. The second uses an alias from `PROJECTS` in
`config.json`:

```json
{
  "PROJECTS": {"myrepo": "/home/you/projects/myrepo"}
}
```

The third uses an absolute path. If the directory doesn't exist, the bot asks you to pick one of the existing `PROJECTS` folders before the model picker, or to cancel. The new topic remembers the directory, so you
only need the prefix when starting a session.

Within a topic, send messages, photos, or files. Images go to the agent as
images; other attachments are saved locally and passed as file paths. The agent
can send screenshots, documents, and other files back. A live status message
shows tool activity while it works.

Voice messages and video notes reach the agent as files unless you turn on
transcription. The bot then sends each recording to a server that speaks
OpenAI's `/audio/transcriptions` API, quotes the transcript under your
recording so you can see what it heard, and gives the agent the text along
with the file path. The agent knows the text came from speech recognition, so
it reads past misheard words by context and asks when it can't. Groq's free plan works out of the box: put the key in `.env` as
`TRANSCRIPTION_API_KEY` and enable the block in `config.json`:

```json
"TRANSCRIPTION": {
  "enabled": true,
  "url": "https://api.groq.com/openai/v1",
  "model": "whisper-large-v3-turbo"
}
```

An optional `"language": "ru"` skips language detection. To keep audio on your
machine, point `url` at a self-hosted Whisper server with the same API, such as
[speaches](https://github.com/speaches-ai/speaches). If transcription fails, the
bot tells you and passes the file on as before. Audio files you send as music
stay files.

If an outgoing attachment fails, the agent receives the failed file paths and
delivery status, including partial uploads. It is instructed to tell you
immediately instead of splitting the files into smaller batches to retry.

Codex can ask questions while it works. Each native question appears as a
separate message with any suggested answers. **Reply to that message** to answer
that particular question; you can use your own wording. Replies to asynchronous
questions reach the active Codex turn without interrupting it. If the turn has
finished, the reply starts a new turn with the question included as context.
Unanswered asynchronous questions remain answerable after a bot restart.

Structured Codex input requests collect replies to all their questions before
returning the result. They expire after `PERMISSION_TIMEOUT_MINUTES` (10 minutes
by default), or close when the turn stops or the session ends. Missing answers
are never filled with a suggested choice. A reply to an expired request is sent
as conversation context, with a notice that the original request has closed.
Native questions appear even with `/progress off`; they are separate from
permission approvals. Replies to other messages include the quoted message as
context. Ordinary messages continue to queue for Codex's next turn.

### Commands

Commands accept typos and abbreviations: `/modee` opens `/model`, and `/usaeg`
or `/usa` runs `/usage`. Matching completes prefixes first, then chooses the
smallest edit distance (including swapped adjacent letters), with no threshold.
Ties follow the command menu order. Arguments are preserved; `/agent` remains
an alias for `/provider`. Commands addressed to another bot are ignored.
Messages and attachment captions starting with `/` are handled as commands and
never forwarded as normal agent prompts. In the launcher (new session chat),
`/path <task>` selects a working directory instead: paths containing another
slash, the root `/`, and existing directories such as `/tmp` are accepted.
This also works in attachment captions. Inside session topics, slash messages
remain commands.

- `/provider` — choose Claude, Codex, Antigravity (`agy`), or OpenRouter for the next session.
  Existing topics keep their provider.
- `/model` — choose a model or configured preset; `/model <id>` sets one directly.
- `/effort` — choose reasoning effort; `/effort high` sets it directly.
- `/stop` — interrupt the current turn while keeping the session history.
- `/retry` — configure the global Codex model-capacity retry window;
  `/retry <0–60>` sets its duration in minutes, and `/retry 0` disables
  automatic retries globally. Works in the launcher and session topics.
- `/btw <question>` — ask Claude or Codex a side question without interrupting
  the main task or adding the exchange to its history.
- `/compact` — compact the session's context, like `/compact` in the CLI.
  Claude takes optional instructions (`/compact keep the API decisions`);
  Codex compacts without them. Neither reports progress, only start and end,
  so the status line shows `🗜 compacting…` with the elapsed time, and the
  summary shows the context size before and after (`🗜 152.3k→18.1k`).
  Automatic compactions in the middle of a turn appear the same way. Codex
  knows the size before only if this bot process saw an earlier turn.
- `/usage` — show usage and available plan limits. In the launcher, show totals
  across retained topics. Codex token counts are read from native session logs,
  including spawned agents; adopted sessions include their terminal history.
  Ephemeral Codex `/btw` forks have no persisted rollout and are excluded from
  the native log totals.
  Plan limits come directly from the account and include usage outside Telegram.
  The `🧠` allowance percentages in Codex turn summaries use an estimated weekly
  capacity of 8,500 credits, not an official conversion for every plan. Credit
  rates alone do not determine included subscription usage. The summary shows
  this turn, then the full session history, which can span several reset windows.
  Claude turn summaries show the same `🧠 turn | session` pair. The bot prices
  each response in local transcripts at API rates and learns how many dollars
  make up 1% of the week by comparing that spend with the account's reported
  weekly percent. Until the weekly percent has risen 10 points under
  observation the figures are upper bounds, which only ever come down; `/usage`
  shows the current ratio. Usage on claude.ai or
  other machines can only make the estimate read high, never low.
- `/resume` — get the command to continue a Claude, Codex or Antigravity session in a terminal.
- `/id` — show the session ID.
- `/progress off|brief|detailed` — set progress messages. In the launcher,
  this is the persistent default for new sessions; inside a topic, it changes
  only that topic.
- `/toolcalls off|only_file_edits|full` — control separate tool-call messages.
  Messages show a short command or path instead of the full tool input.

Model and effort changes apply from the next turn and persist in that topic.
In the launcher, they apply only to the next session. Use `/model default` or
`/effort default` to reset them. Progress defaults to `off`; its launcher
setting is stored across restarts. Tool-call messages also default to `off`,
and the live status message still appears.

When a Codex main turn fails because the selected model is at capacity, its
error message includes **Retry settings** and **Change model** buttons.
The default is a **3-minute retry window**, with attempts **30 seconds** apart.
Its duration is **0–60 minutes**, measured from the first capacity failure,
including time spent on requests and in pickers. No automatic attempt starts
at or after the deadline. This one global setting applies to all existing and
new Codex topics and persists across restarts; there are no topic overrides.
Changing it also updates currently waiting topics. It does not apply to quota,
authentication, or connection errors. Retries keep the selected model.
No fallback model is chosen.
An accepted request continues from its existing history, including attachments
and completed work; a rejected request is submitted again with its original input.

**Retry now** bypasses the wait (and can start a fresh retry sequence after the
time window has ended). **Stop** and `/stop` cancel recovery. New user input also
cancels the old retry so it cannot replay after a newer task. The error message
is updated in place as retries proceed. Opening a recovery settings or model
picker pauses the wait; **Change model** uses the same model/preset choices as
`/model` and retries immediately after confirmation. Cancelling or timing out
that model picker resumes the previous retry policy. Session shutdown or a bot
restart cancels pending retries; the saved global duration remains.

When **Claude or Codex subscription usage limits** are exhausted, the bot waits
for them to recover by default; no button press is needed. The error message
shows the wait and a **Stop** button. This is separate from model-capacity
retries. The bot checks the provider's account limits every **20 minutes** and
at the reported reset time, so an early reset can resume the task too. If both
the 5-hour and weekly windows are exhausted, it waits until both recover.
Model-specific windows apply only to the selected model. Account checks do not
consume a model turn.

Once quota is available, the bot continues in the **same native session**.
Accepted requests continue from their existing history; requests rejected before
acceptance retain their original input and attachments. If account limits are
unavailable, it tries the task every 20 minutes (or at a provider reset hint).
Another quota rejection keeps the wait active without another button press.
**Stop**, `/stop`, new user input, session shutdown, or a bot restart cancels
the wait. Waiting topics are kept alive and excluded from idle-topic deletion.

### Continue a terminal session in Telegram

With the bot running, install the integration once from this repository:

```bash
npm run install-command
```

Then invoke it inside the terminal session you want to move:

```text
Claude Code: /telegramify
Codex:       $telegramify
```

It returns a topic link. For **Codex**, Telegram continues in a **persistent native
fork** with its own session ID and a snapshot of the original's saved history.
This is the default; no extra flag is needed. The agent explicitly reports that
it is a fork. The original remains available in the terminal, and a background
Codex server holding it open does not block the fork. Later messages in the two
sessions are independent. Both use the same project files, so avoid simultaneous
edits. An unfinished terminal turn may be only partially included in the snapshot.

Calling the integration again for either the original or its Telegram fork
returns the existing fork topic, including after a bot restart. Older Codex topics
that directly adopted the original keep their binding; calling `telegramify` for
that original now creates a new fork topic. Native sessions are never deleted.

For **Claude Code**, the topic continues the same session. Don't use that session
in the terminal and Telegram at the same time: both write to the same transcript.
Calling the integration again returns the existing topic.

After updating an existing installation, run `npm run install-command` again to
refresh the agent's instructions, and restart the bot to load the updated code.

You can also select a session from the shell:

```bash
npm run telegramify -- --provider claude --session <session-id>
npm run telegramify -- --provider codex --session <session-id>
```

### Start a session from a script

A cron job or another program can start a session without the launcher:

```bash
npm --prefix /path/to/ai-telegram-forum run --silent launch -- \
  --cwd @myrepo --preset Opus --title "⏰ Weekly build report" \
  --prompt-file task.md
```

Nobody answers a picker for these, so the command names everything itself:

- `--prompt "…"` or `--prompt-file <file>` (`-` reads stdin);
- `--cwd`: an absolute path or a `PROJECTS` alias with `@`; `DEFAULT_CWD` if omitted;
- `--preset <name>`, or `--model`, `--effort` and, for Codex, `--service-tier`.
  A `claude-…` model selects Claude; other models need `--provider`. With
  neither, the session starts on the default preset;
- `--title`: a fixed topic title. Without it, the topic is named like a
  launcher one and Claude renames it later.

The command checks the request against `config.json` and exits non-zero on a
mistake, such as an unknown preset or a missing folder. Then it writes the request
to `LAUNCH_QUEUE_PATH` (`./data/launch-queue` by default) and prints its id.
The bot checks the queue every few seconds. It opens the topic, posts the
prompt there, and logs the launch in the launcher with ⏰. If the bot is down,
the request waits for it. If Telegram is unreachable, the bot retries every
minute. Requests that fail validation on the bot's side move to `failed/`
next to a `.error` file, and the launcher says why.

A program on this machine can also type into an existing topic, as you: a
desktop panel with a reply box, for example. It writes one JSON file per
message into `MESSAGE_QUEUE_PATH` (`./data/message-queue` by default), with the
launch queue's protocol: write `.<id>.tmp`, then rename it to `<id>.json`.

```json
{"thread_id": 1234, "text": "да, делай", "from": "Оракул"}
```

The bot checks the folder every second. It posts a copy to the topic
(`🖥 Оракул:` and the text), so the topic keeps the whole conversation, then
hands the text to the session exactly like a Telegram message. A file that
names no session topic moves to `failed/` with a `.error` file. If Telegram is
unreachable, the message waits and the bot retries.

`{"thread_id": 1234, "action": "close", "from": "Оракул"}` closes a topic
instead, quietly: the live session ends and the bot marks the topic closed,
but nothing is posted to Telegram, the Telegram topic stays open and its title
keeps its mark (the owner has already moved on). The transcript stays; writing
in the topic again resumes the session.

### Model presets

`config.json` holds the default models (`CLAUDE_MODEL`, `CODEX_MODEL`,
`OPENROUTER_MODEL`, `ANTIGRAVITY_MODEL`) and one `PRESETS` block for all agents. Each preset names
its own `provider`. The launch picker shows every preset, and picking one of
another provider switches the new topic to that agent. `/model` inside a topic
offers only that topic's provider presets.

```json
{
  "PROVIDER": "claude",
  "PRESETS": {
    "Opus": {"provider": "claude", "model": "claude-opus-5-5", "effort": "high"},
    "Decent": {"provider": "codex", "model": "gpt-5.6-sol", "effort": "high"},
    "Quick": {"provider": "codex", "model": "gpt-5.6-sol", "effort": "low", "fast": true},
    "Free": {"provider": "openrouter", "model": "openrouter/free"}
  },
  "DEFAULT_PRESET": "Opus"
}
```

`DEFAULT_PRESET` must belong to `PROVIDER`; without it the launch starts on that
provider's first preset. After `/provider codex`, the launch starts on the first
Codex preset. Labels must be unique, ignoring case.

Fields per provider:

- `claude`: `model` (a `claude-…` id) and `effort` (`low` to `max`).
- `codex`: `model`, `effort` (`minimal` to `max`, `light` = `low`), and
  `serviceTier` (`default` or `fast`; `"fast": true` works too).
- `antigravity`: `model` (an id from `agy models` without the thinking suffix,
  such as `gemini-4-hydrogen`) and `effort` (`low`, `medium`, `high`, `xhigh`,
  Antigravity's thinking level).
- `openrouter`: `model` (an id or an openrouter.ai link), plus optional
  `temperature`, `max_tokens`, `reasoning`, `routing` (OpenRouter provider
  preferences) and up to three `fallbacks`. OpenRouter presets appear only
  when `.env` has an API key.

A launcher `/model` or `/effort` choice that matches no preset shows up as
**Custom**. With no presets at all, the picker shows separate model and effort
grids. Optional `CODEX_EFFORT` sets the Codex default effort before Codex's
native configuration. The old `CODEX_PRESETS`, `CODEX_DEFAULT_PRESET` and
`OPENROUTER_PRESETS` keys now fail with a hint; `npm run migrate-config`
converts them when it moves settings out of `.env`.

## Permissions and stored data

**Agents can edit files and run shell commands on the host machine.** Keep
`.env` private and run the bot under an OS account with access only to the
projects it needs.

`"PERMISSION": "auto"` in `config.json` is the default:

- Claude and OpenRouter auto-approve tools listed in `ALLOWED_TOOLS` and ask for
  other tools in Telegram. Recognized destructive shell commands also require
  approval. Unanswered prompts expire after 10 minutes by default.
- Antigravity asks through `agy`'s own permission rules: what they let through
  runs, and everything they would prompt for goes through the same check as
  Claude. Shell commands count as `Bash` and file edits as `Edit` for
  `ALLOWED_TOOLS`.
- Codex uses a `workspace-write` sandbox with network access. It cannot ask for
  interactive tool approval through Telegram; blocked operations return errors.
  Native questions requesting user input are supported separately.

`"PERMISSION": "bypass"` removes these approval checks and gives Codex full filesystem
access. Even in `auto`, the default tool list allows file edits and shell commands.

Idle topics are deleted after **7 days** by default (`"DELETE_AFTER_HOURS": 168`).
Set `"DELETE_AFTER_HOURS": 0` in `config.json` and restart the bot to disable automatic
topic deletion. When enabled, deletion removes
the Telegram topic and its database entry, but keeps agent transcripts and
attachments on disk. Claude and Codex sessions remain resumable from the terminal.

A mark in front of a topic's name shows where its session stands: 🧠 the agent
is working, ❗️ it is waiting on you (a permission prompt, a question, or a
message it sent with `needs_user`, until you write back), no mark: it's done
and reported back. A state must hold for 10 seconds
before the name follows, so a quick background report doesn't rename twice. Of
the topics that predate this feature, only the 50 most recently active get a
mark; the rest keep their name until they're used again. Pick other marks under
`TOPIC_MARKS` in `config.json` (Telegram drops a leading ✅), or set it to
`false` to leave names alone. Every rename leaves a service line, which the bot
deletes; Telegram rate-limits renames, so the bot never repeats one and paces
the backfill.

Bot state and attachments are stored under `data/` by default. Claude and Codex
keep their native session history; OpenRouter history defaults to
`data/openrouter-sessions/`.

## Development

```bash
npm run dev        # restart on source changes
npm run typecheck  # check TypeScript
npm test           # run tests
```

See [docs/architecture.md](./docs/architecture.md) for module boundaries and
[AGENTS.md](./AGENTS.md) for contribution rules.

## License

[MIT](./LICENSE)
