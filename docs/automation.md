[← README](../README.md)

# Automation

## Start a session from a script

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

## Type into a topic from a program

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

`{"thread_id": 1234, "action": "stop", "from": "Оракул"}` interrupts the running
turn, like `/stop` in the topic. The history stays, and so does input queued for
later. With no turn running, the file moves to `failed/` with `nothing running`;
a failed stop is never retried, because it could hit a later turn.

## Answer "status?" without the agent

Asking a busy agent how far it is costs a turn over its whole context, and the
answer waits for the step it is on. A program that can tell from the transcript
does it better. Name it in `config.json`:

```json
"PROGRESS_COMMAND": {
  "command": ["/path/to/program", "progress", "{session}"],
  "words": ["status", "статус"],
  "line": ["--line"]
}
```

`{session}` becomes the session id, and what the program prints is the answer.
While a turn runs, a message that is just one of the `words` (case and
punctuation aside) gets that answer and never reaches the agent. An idle agent
still gets the message itself, and so does a busy one when the program fails or
prints nothing.

After five minutes the live line of a turn also starts with the progress: the
first line of the program's output with the `line` arguments added, refreshed
every ten minutes at most. Without `PROGRESS_COMMAND` nothing changes.

## Draw charts, diagrams and tables

Telegram shows none of these, and an agent that can't draw falls back to walls
of numbers. A program of yours can do it. Name it in `config.json`:

```json
"FIGURES": {
  "command": ["/path/to/program", "--dir", "{dir}"],
  "prompt": "- A fenced `chart` or `mermaid` block in `text` arrives as a picture. …"
}
```

A message with a `chart` or `mermaid` block, or a table of three or more
columns, goes to the program on stdin. It writes the pictures into `{dir}` and
prints JSON: `rest` is the text without the blocks it drew, `files` the pictures
in order, `errors` what is wrong with a block. The pictures go out with the rest
of the text as their caption, and `{dir}` is removed. With `errors` nothing is
sent: the agent reads them, fixes the block and sends again. When the program
fails or prints nothing usable, the message goes out as it is.

`prompt` replaces the "no tables" rule in the agent's instructions, so describe
there which blocks it may write. Without `FIGURES` nothing changes.
