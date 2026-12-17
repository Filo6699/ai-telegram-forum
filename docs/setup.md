[← README](../README.md)

# Setup

## 1. Prepare the machine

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

## 2. Set up Telegram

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

## 3. Configure and start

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
`OPENROUTER_MODEL` in `config.json`. See [`.env.example`](../.env.example) for
local values and [`config.example.json`](../config.example.json) for portable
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
