# Security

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

Bot state and attachments are stored under `data/` by default. Claude and Codex
keep their native session history; OpenRouter history defaults to
`data/openrouter-sessions/`.

## Reporting a vulnerability

Report privately through
[GitHub security advisories](https://github.com/Filo6699/ai-telegram-forum/security/advisories/new),
not in a public issue.
