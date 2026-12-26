import { readFileSync } from "node:fs";
import { z } from "zod";
import { rejectLegacyPresets } from "./presets.ts";

const text = z.string().trim().min(1);
const positive = z.number().finite().positive();
const TRANSCRIPTION_URL = "https://api.groq.com/openai/v1";
const TRANSCRIPTION_MODEL = "whisper-large-v3-turbo";

/** Portable bot settings. Credentials and local DB/heartbeat paths stay in .env. */
export const settingsSchema = z.strictObject({
  LAUNCHER_THREAD_ID: z.union([z.literal("General"), z.number().int().positive()]).default("General"),
  DEFAULT_CWD: text.default("."),
  PROJECTS: z.record(z.string(), text).default({}),
  PROVIDER: z.enum(["claude", "codex", "openrouter", "antigravity"]).default("claude"),
  CLAUDE_MODEL: text.default("claude-opus-5-6"),
  CODEX_MODEL: text.default("gpt-5.6-sol"),
  CODEX_CONTEXT_WINDOW: positive.int().optional(),
  // One block for every agent; each entry names its own provider.
  PRESETS: z.record(z.string(), z.unknown()).optional(),
  DEFAULT_PRESET: text.optional(),
  // Antigravity runs through the official `agy acp` server, signed in however
  // `agy` itself is (Google account, Gemini API key or Agent Platform).
  ANTIGRAVITY_COMMAND: text.default("agy"),
  ANTIGRAVITY_MODEL: text.default("gemini-4-hydrogen"),
  CODEX_EFFORT: z.enum(["minimal", "low", "medium", "high", "xhigh", "max"]).optional(),
  OPENROUTER_MODEL: text.default("openrouter/free"),
  OPENROUTER_HISTORY_PATH: text.default("./data/openrouter-sessions"),
  OPENROUTER_MAX_STEPS: positive.int().default(24),
  OPENROUTER_TURN_TIMEOUT_MINUTES: positive.default(30),
  OPENROUTER_MAX_TOOL_OUTPUT: positive.int().default(20_000),
  OPENROUTER_CONTEXT_WINDOW: positive.int().default(64_000),
  PERMISSION: z.enum(["auto", "bypass"]).default("auto"),
  ALLOWED_TOOLS: z.array(text).default(["Read", "Glob", "Grep", "Edit", "Write", "Bash"]),
  // Zero disables automatic topic deletion.
  DELETE_AFTER_HOURS: z.number().finite().nonnegative()
    .refine((hours) => Number.isFinite(hours * 3600_000), "must produce a finite duration")
    .default(168),
  SESSION_IDLE_MINUTES: positive.default(20),
  // Marks put in front of a topic's name by session state; false leaves names alone.
  // An empty mark leaves the bare title; Telegram drops a leading ✅ anyway.
  TOPIC_MARKS: z.union([z.literal(false), z.strictObject({
    working: z.string().trim().default("🧠"),
    waiting: z.string().trim().default("❗️"),
    done: z.string().trim().default(""),
    closed: z.string().trim().default("📁"),
  })]).default({ working: "🧠", waiting: "❗️", done: "", closed: "📁" }),
  PERMISSION_TIMEOUT_MINUTES: positive.default(10),
  INBOX_PATH: text.default("./data/inbox"),
  // Launches queued by other programs on this machine (`npm run launch`).
  LAUNCH_QUEUE_PATH: text.default("./data/launch-queue"),
  // Messages other programs on this machine type into an existing topic
  // (the «Оракул» panel), as if the user had sent them in Telegram.
  MESSAGE_QUEUE_PATH: text.default("./data/message-queue"),
  // A program that tells where a session stands without asking its agent: it
  // prints the text to show. {session} in the command is the session id. While
  // a turn runs, a message that is just one of the words gets this answer, and
  // the live line of a long turn starts with the first line of the short form.
  PROGRESS_COMMAND: z.strictObject({
    command: z.array(text).min(1),
    words: z.array(text).default(["status"]),
    line: z.array(text).default(["--line"]),
  }).optional(),
  // A program that draws what Telegram can't show: it reads a message with
  // charts, diagrams or tables on stdin and prints {"rest", "files", "errors"}.
  // {dir} in the command is a folder for the pictures. `prompt` replaces the
  // "no tables" rule and tells the agent which blocks to write.
  FIGURES: z.strictObject({
    command: z.array(text).min(1),
    prompt: text,
  }).optional(),
  // Voice and video notes become text through an OpenAI-compatible
  // transcription server. Off unless enabled; the key lives in .env.
  TRANSCRIPTION: z.strictObject({
    enabled: z.boolean().default(false),
    url: text.default(TRANSCRIPTION_URL),
    model: text.default(TRANSCRIPTION_MODEL),
    language: text.optional(),
  }).default({ enabled: false, url: TRANSCRIPTION_URL, model: TRANSCRIPTION_MODEL }),
});

export type Settings = z.infer<typeof settingsSchema>;

export function parseSettings(raw: unknown): Settings {
  rejectLegacyPresets(raw);
  const result = settingsSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid config.json: ${result.error.issues.map((issue) =>
      `${issue.path.join(".") || "settings"}: ${issue.message}`).join("; ")}`);
  }
  return result.data;
}

export function loadSettings(path: string): Settings {
  let source: string;
  try {
    source = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return parseSettings({});
    throw new Error(`Cannot read config.json at ${path}`, { cause: error });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    throw new Error(`Invalid JSON in config.json at ${path}`);
  }
  return parseSettings(raw);
}
