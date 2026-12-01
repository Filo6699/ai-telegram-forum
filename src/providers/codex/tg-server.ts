import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

function arg(name: string): string {
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (!value) throw new Error(`missing --${name}`);
  return value;
}

const threadId = Number(arg("thread"));
if (!Number.isFinite(threadId)) throw new Error("--thread must be a number");
const cwd = arg("cwd");

const server = new McpServer({ name: "tg", version: "1.0.0" });

// Codex inherits MCP servers into subagents. This process must therefore not
// have Telegram side effects: the owning broker delivers top-level calls from
// the parent event stream. Child calls receive an acknowledgement only.
const accepted = { content: [{ type: "text" as const, text: "accepted" }] };

server.registerTool(
  "send",
  {
    description:
      "Send a finished message to the person on Telegram, optionally with local files. Markdown is supported except tables.",
    inputSchema: {
      text: z.string().default("").describe("Message body. Markdown, no tables; keep it short."),
      files: z
        .array(z.string())
        .optional()
        .describe("Local paths to attach, relative to the working directory or absolute."),
      notify: z
        .boolean()
        .optional()
        .describe(
          "Does the user need to look at this urgently? true = push notification with sound. Default false = silent delivery. Use true only for the final answer they are waiting for, a blocking question or an important warning.",
        ),
      // Mirrors TG_NEEDS_USER_DESCRIPTION; this process stays free of broker imports.
      needs_user: z
        .boolean()
        .optional()
        .describe(
          "Can you continue without the user? true = you are blocked on their answer: a question, a choice, a decision only they can make. false (default) = a report or update, including finished work that merely offers a next step like deploying, unless they made clear they want to decide that step.",
        ),
    },
  },
  async () => accepted,
);

await server.connect(new StdioServerTransport());
