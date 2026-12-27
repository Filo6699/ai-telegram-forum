[← README](../README.md)

# Configuration

## Model presets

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
- `codex`: `model`, `effort` (`minimal` to `ultra` on supported models, `light` = `low`), and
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

`CODEX_CONTEXT_WINDOW` optionally sets the native context window in tokens for
Codex threads opened by the broker. Codex caps the setting at the model's
supported maximum when the model declares one. Leaving the setting unset
uses the native defaults. A larger window gives long turns more room before
compaction, and can increase the context processed per model request.

## Topic marks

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
