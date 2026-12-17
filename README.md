<p align="center">
  <img src="docs/assets/banner.webp" alt="ai-telegram-forum: coding agents in Telegram forum topics" width="100%">
</p>

<p align="center">
  <b>Run Claude Code, Codex, Antigravity and OpenRouter agents from a Telegram forum.</b><br>
  One topic is one native agent session, running on your own machine.
</p>

<p align="center">
  <a href="https://github.com/Filo6699/ai-telegram-forum/actions/workflows/ci.yml"><img src="https://github.com/Filo6699/ai-telegram-forum/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A522-229ED9" alt="Node.js 22 or later">
  <img src="https://img.shields.io/badge/TypeScript-strict-229ED9" alt="TypeScript">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-229ED9" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/usage.md">Usage</a> ·
  <a href="docs/commands.md">Commands</a> ·
  <a href="docs/configuration.md">Configuration</a> ·
  <a href="SECURITY.md">Security</a>
</p>

<p align="center">
  <img src="docs/screenshots/launcher.png" alt="The launcher topic: a task arrives and the bot offers its model presets" width="49%">
  <img src="docs/screenshots/session.png" alt="A session topic: the task with its Cancel button, the turn summary and the agent's reply" width="49%">
</p>

Send a task to General and the bot opens a topic for it. Each topic keeps its
own session, history and working directory. Agents work on your local projects,
run commands and send files back. Only one Telegram user can reach the bot.

## What it does

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/threads.png" width="88" alt=""><br><b>A topic per session</b><br>Every task gets its own topic, history and folder. A mark on the name shows whether the agent works 🧠 or waits for you ❗️.</td>
    <td width="33%" valign="top"><img src="docs/assets/terminal.png" width="88" alt=""><br><b>Terminal to phone</b><br><code>/telegramify</code> moves a running Claude Code or Codex session into a topic. <a href="docs/terminal-sessions.md">How it works</a></td>
    <td width="33%" valign="top"><img src="docs/assets/mic.png" width="88" alt=""><br><b>Files and voice</b><br>Send photos, files and voice notes; the agent sends screenshots and documents back. <a href="docs/usage.md#voice-messages">Transcription</a></td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/assets/hourglass.png" width="88" alt=""><br><b>Waits out limits</b><br>When a plan limit runs out, the task resumes in the same session once it recovers. <a href="docs/commands.md#waiting-out-usage-limits">Details</a></td>
    <td valign="top"><img src="docs/assets/padlock.png" width="88" alt=""><br><b>Approvals in the chat</b><br>Destructive commands and unlisted tools wait for your tap in Telegram. <a href="SECURITY.md">Permissions</a></td>
    <td valign="top"><img src="docs/assets/mailbox.png" width="88" alt=""><br><b>Start from scripts</b><br>A cron job or local program opens a topic or types into one through a queue folder. <a href="docs/automation.md">Automation</a></td>
  </tr>
</table>

## Agents

<table>
  <tr>
    <td width="25%" align="center" valign="top"><a href="https://docs.anthropic.com/en/docs/claude-code/overview"><img src="docs/assets/logos/claude.png" width="64" alt="Claude Code"></a><br><b>Claude Code</b><br><sub>signs in with the <code>claude</code> CLI</sub><br><sub>asks in Telegram for tools outside <code>ALLOWED_TOOLS</code></sub></td>
    <td width="25%" align="center" valign="top"><a href="https://developers.openai.com/codex"><img src="docs/assets/logos/codex.png" width="64" alt="Codex"></a><br><b>Codex</b><br><sub>signs in with <code>codex login</code></sub><br><sub><code>workspace-write</code> sandbox, native questions in Telegram</sub></td>
    <td width="25%" align="center" valign="top"><a href="https://antigravity.google"><img src="docs/assets/logos/antigravity.png" width="64" alt="Antigravity"></a><br><b>Antigravity</b><br><sub>Google's <code>agy</code> CLI through the official <code>agy acp</code> server</sub><br><sub><code>agy</code>'s own rules, then the same check as Claude</sub></td>
    <td width="25%" align="center" valign="top"><a href="https://openrouter.ai"><img src="docs/assets/logos/openrouter.png" width="64" alt="OpenRouter"></a><br><b>OpenRouter</b><br><sub>an API key in <code>.env</code></sub><br><sub>same as Claude</sub></td>
  </tr>
</table>

Presets mix agents freely: the picker shows all of them, and picking one switches
the new topic to its agent. See [configuration](docs/configuration.md#model-presets).

## Quick start

You need Node.js 22 or later and a sign-in for at least one agent. Run the bot as
the OS user that owns your CLI credentials and projects.

```bash
git clone https://github.com/Filo6699/ai-telegram-forum.git
cd ai-telegram-forum
npm install
cp .env.example .env
cp config.example.json config.json
```

1. Create a bot with [@BotFather](https://t.me/BotFather) and turn its privacy mode off with `/setprivacy`.
2. Create a group with **Topics** on and add the bot as an admin with **Manage Topics**.
3. Put the bot token, the group ID and your user ID into `.env`.
4. Set `DEFAULT_CWD` and `PROVIDER` in `config.json`.
5. Run `npm start` and send a task in General.

Where to find the IDs, every setting, and migration from an older `.env`:
[setup guide](docs/setup.md).

```text
fix the failing login test
@myrepo add a health endpoint
/srv/app explain how authentication works
```

## Documentation

- [Setup](docs/setup.md): machine, Telegram group, `.env` and `config.json`
- [Usage](docs/usage.md): launcher, files, voice, Codex questions
- [Commands](docs/commands.md): `/model`, `/usage`, `/compact`, retries and limit waits
- [Configuration](docs/configuration.md): model presets and topic marks
- [Terminal sessions](docs/terminal-sessions.md): `/telegramify` for Claude Code and Codex
- [Automation](docs/automation.md): launch and message queues for scripts
- [Security](SECURITY.md): permissions and stored data
- [Architecture](docs/architecture.md): module boundaries

> [!WARNING]
> Agents can edit files and run shell commands on the host. Keep `.env` private
> and run the bot under an account that can reach only the projects it needs.

## Development

```bash
npm run dev        # restart on source changes
npm run typecheck  # check TypeScript
npm test           # run tests
```

Contribution rules are in [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)
