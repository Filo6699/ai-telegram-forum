import { GrammyError } from "grammy";
import { cfg } from "../config/env.ts";
import { parseMessageRequest, type MessageRequest } from "../sessions/message-request.ts";
import { claimLaunches, failLaunch, finishLaunch, releaseLaunch, requeueTaken } from "../storage/launch-queue.ts";

/** A person waits on the other side, so look often; a readdir a second is cheap. */
const POLL_MS = 1_000;
const RETRY_MS = 30_000;

/**
 * Deliver messages queued for existing topics. Same file protocol as the
 * launch queue (`storage/launch-queue.ts`), in its own folder. `deliver`
 * returns once the message is posted to the topic and handed to its session;
 * it throws `RejectedMessage` for a request that can never be delivered.
 */
export class RejectedMessage extends Error {}

export function startMessageQueue(deliver: (message: MessageRequest) => Promise<void>): void {
  const dir = cfg.messageQueuePath;
  const back = requeueTaken(dir);
  if (back.length) console.warn(`[messages] requeued ${back.length} message(s) the last run never delivered`);

  const reject = (id: string, err: unknown): void => {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`[messages] ${id} rejected: ${reason}`);
    failLaunch(dir, id, reason);
  };
  let busy = false;
  let pausedUntil = 0;
  const poll = async (): Promise<void> => {
    if (busy || Date.now() < pausedUntil) return;
    busy = true;
    try {
      for (const { id, text } of claimLaunches(dir)) {
        if (Date.now() < pausedUntil) {
          releaseLaunch(dir, id);
          continue;
        }
        let message: MessageRequest;
        try {
          message = parseMessageRequest(JSON.parse(text));
        } catch (err) {
          reject(id, err);
          continue;
        }
        try {
          await deliver(message);
          finishLaunch(dir, id);
          console.log(`[messages] ${id} delivered to topic ${message.thread_id}`);
        } catch (err) {
          // A 400 from Telegram (the topic was deleted, say) won't change on retry.
          if (err instanceof RejectedMessage || (err instanceof GrammyError && err.error_code === 400)) {
            reject(id, err);
            continue;
          }
          // Telegram unreachable, most likely: keep it and try again.
          console.error(`[messages] ${id} not delivered, retrying in ${RETRY_MS / 1000}s:`, err);
          releaseLaunch(dir, id);
          pausedUntil = Date.now() + RETRY_MS;
        }
      }
    } catch (err) {
      console.error("[messages] poll failed:", err);
    } finally {
      busy = false;
    }
  };

  void poll();
  setInterval(() => void poll(), POLL_MS).unref?.();
}
