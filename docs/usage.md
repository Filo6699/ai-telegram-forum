[← README](../README.md)

# Using it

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

## Inside a topic

Within a topic, send messages, photos, or files. Images go to the agent as
images; other attachments are saved locally and passed as file paths. The agent
can send screenshots, documents, and other files back. A live status message
shows tool activity while it works.

When Codex is working, follow-up text and images are submitted to its active
turn without interrupting it. If the turn has already ended or the topic is
running a standalone `/compact`, the follow-up starts the next turn.

## Voice messages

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

## Codex questions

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
context.
