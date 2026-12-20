[← README](../README.md)

# Commands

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
- `/autocompact` — this topic's own auto-compact window, Claude only:
  `/autocompact 800k` (100k–1M tokens), `/autocompact auto` hands it back to
  Claude's settings, no argument shows it. It applies to the running session
  and survives restarts; other topics keep the global setting.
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

## Model capacity retries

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

## Waiting out usage limits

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
So does a turn Claude Code runs by itself under the limit, such as a background
task reporting back and getting only a synthetic reply: the task counts as
resumed only once the model itself answers. The continuation asks the agent to
check its background agents and shells and restart the ones the limit stopped.
When one topic hits the limit, other topics of the same provider with background
work running wait for the reset too, if the limit applies to their model.
**Stop**, `/stop`, new user input, or session shutdown cancels the wait. A bot
restart doesn't: waits are saved and picked up again on startup. Waiting topics
are kept alive and excluded from idle-topic deletion.
