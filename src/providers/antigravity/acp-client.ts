import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { cfg } from "../../config/env.ts";

const START_TIMEOUT_MS = 60_000;

export class AcpError extends Error {
  constructor(message: string, readonly code: number, readonly data?: unknown) {
    super(message);
  }
}

export interface AcpNotification {
  method: string;
  params?: any;
}

export interface AcpRequest extends AcpNotification {
  id: string | number;
  /** Settled at most once; a closed connection drops the answer. */
  respond(result: unknown): void;
}

/**
 * One `agy acp` process: Google's documented Agent Client Protocol server,
 * JSON-RPC over stdio. The bot never talks to Google's APIs itself — sign-in,
 * quota and model access all stay inside the official binary.
 */
export class AcpClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private starting: Promise<void> | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve(value: any): void; reject(error: Error): void }>();
  private notificationListeners = new Set<(message: AcpNotification) => void>();
  private requestListeners = new Set<(request: AcpRequest) => boolean>();
  private stderr = "";

  constructor(private readonly args: string[] = []) {}

  get running(): boolean {
    return this.child !== null;
  }

  async request<T>(method: string, params?: unknown): Promise<T> {
    await this.start();
    return this.write<T>(method, params);
  }

  notify(method: string, params?: unknown): void {
    this.child?.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }

  onNotification(listener: (message: AcpNotification) => void): () => void {
    this.notificationListeners.add(listener);
    return () => this.notificationListeners.delete(listener);
  }

  /** A listener returns true when it owns the request. */
  onRequest(listener: (request: AcpRequest) => boolean): () => void {
    this.requestListeners.add(listener);
    return () => this.requestListeners.delete(listener);
  }

  close(): void {
    const child = this.child;
    this.child = null;
    child?.kill();
    this.failAll(new Error("Antigravity ACP server closed"));
  }

  private async start(): Promise<void> {
    if (this.child) return;
    this.starting ??= this.open().finally(() => { this.starting = null; });
    return this.starting;
  }

  private async open(): Promise<void> {
    const child = spawn(cfg.antigravityCommand, ["acp", ...this.args], {
      stdio: ["pipe", "pipe", "pipe"],
      // An update replacing the binary under a live session is not something
      // a long-running bot should trigger; `agy update` stays the user's call.
      env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
    });
    this.child = child;
    this.stderr = "";
    child.stderr.on("data", (chunk) => {
      this.stderr = (this.stderr + String(chunk)).slice(-4000);
    });
    child.on("error", (err) => {
      if (this.child !== child) return;
      this.child = null;
      this.failAll(new Error(`Couldn't start ${cfg.antigravityCommand}: ${err.message}`));
    });
    child.on("exit", (code, signal) => {
      if (this.child !== child) return;
      this.child = null;
      const tail = this.stderr.trim().split("\n").slice(-3).join("\n");
      this.failAll(new Error(`Antigravity ACP server exited (${signal ?? code})${tail ? `: ${tail}` : ""}`));
    });
    createInterface({ input: child.stdout }).on("line", (line) => this.receive(line));

    const timer = setTimeout(() => this.close(), START_TIMEOUT_MS);
    try {
      await this.write("initialize", {
        protocolVersion: 1,
        // The agent works on the real filesystem and terminal itself.
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private write<T>(method: string, params?: unknown): Promise<T> {
    const child = this.child;
    if (!child) return Promise.reject(new Error("Antigravity ACP server is not running"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n", (err) => {
        if (!err) return;
        this.pending.delete(id);
        reject(err);
      });
    });
  }

  private receive(line: string): void {
    if (!line.trim()) return;
    let message: any;
    try {
      message = JSON.parse(line);
    } catch {
      console.warn("[agy] unparsable ACP line:", line.slice(0, 200));
      return;
    }
    if (message.method && message.id !== undefined) {
      this.dispatchRequest(message);
    } else if (message.method) {
      for (const listener of this.notificationListeners) {
        try {
          listener(message);
        } catch (err) {
          console.warn("[agy] notification listener failed:", err);
        }
      }
    } else if (typeof message.id === "number") {
      const waiter = this.pending.get(message.id);
      if (!waiter) return;
      this.pending.delete(message.id);
      if (message.error) {
        waiter.reject(new AcpError(message.error.message ?? "ACP error", message.error.code ?? 0, message.error.data));
      } else {
        waiter.resolve(message.result);
      }
    }
  }

  private dispatchRequest(message: any): void {
    const child = this.child;
    let settled = false;
    const reply = (body: object) => {
      if (settled || !child || this.child !== child) return;
      settled = true;
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, ...body }) + "\n");
    };
    const request: AcpRequest = {
      id: message.id,
      method: message.method,
      params: message.params,
      respond: (result) => reply({ result }),
    };
    for (const listener of this.requestListeners) {
      if (listener(request)) return;
    }
    reply({ error: { code: -32601, message: `Method not supported by this client: ${message.method}` } });
  }

  private failAll(error: Error): void {
    for (const waiter of this.pending.values()) waiter.reject(error);
    this.pending.clear();
    for (const listener of this.notificationListeners) {
      listener({ method: "client/closed", params: { error } });
    }
  }
}
