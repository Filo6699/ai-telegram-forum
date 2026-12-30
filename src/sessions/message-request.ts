import { z } from "zod";

/** Who typed it, shown above the copy posted to the topic. */
const from = z.string().trim().min(1).max(40).optional();

/**
 * A request another program on this machine makes for an existing topic, as
 * the user (the «Оракул» panel). A message reaches the topic's agent the way
 * a Telegram message would; `action: "close"` ends the session and closes the
 * topic, as when the user is done with it; `action: "stop"` interrupts the
 * running turn, as `/stop` does.
 */
const messageSchema = z.strictObject({
  thread_id: z.number().int().positive(),
  text: z.string().trim().min(1).max(32_000),
  from,
});

const actionSchema = z.strictObject({
  thread_id: z.number().int().positive(),
  action: z.enum(["close", "stop"]),
  from,
});

export type MessageRequest = z.infer<typeof messageSchema> | z.infer<typeof actionSchema>;

/** Validate a queued request. Throws with the reason. */
export function parseMessageRequest(raw: unknown): MessageRequest {
  // Picked by `action` rather than a union, so a bad request names the field that is wrong.
  const schema = raw && typeof raw === "object" && "action" in raw ? actionSchema : messageSchema;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) =>
      `${issue.path.join(".") || "request"}: ${issue.message}`).join("; "));
  }
  return parsed.data;
}
