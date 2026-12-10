import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cfg } from "../../config/env.ts";
import type { LimitWindow, PlanLimits } from "../../sessions/limits.ts";

const run = promisify(execFile);

interface Bucket {
  name?: string;
  window?: string;
  remaining_fraction?: number | null;
  reset_time?: string | null;
}

interface UsageOutput {
  command?: { data?: { groups?: { name?: string; buckets?: Bucket[] }[] } };
}

export function mapAntigravityUsage(output: UsageOutput): PlanLimits | null {
  const windows: LimitWindow[] = [];
  for (const group of output.command?.data?.groups ?? []) {
    for (const bucket of group.buckets ?? []) {
      const remaining = bucket.remaining_fraction;
      windows.push({
        label: `${group.name ?? "Antigravity"} (${bucket.window ?? bucket.name ?? "window"})`,
        utilization: typeof remaining === "number" ? Math.round((1 - remaining) * 1000) / 10 : null,
        resetsAt: bucket.reset_time ?? null,
      });
    }
  }
  return windows.length ? { subscription: null, windows } : null;
}

/**
 * The quota `agy usage` prints, read through the CLI's own JSON output. Google
 * asked integrations not to call its quota endpoint directly, so this is the
 * only source: no token is read from disk and no Google API is called here.
 */
export async function fetchAntigravityPlanLimits(): Promise<PlanLimits | null> {
  const { stdout } = await run(cfg.antigravityCommand, ["usage", "--json"], {
    timeout: 30_000,
    env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
  });
  return mapAntigravityUsage(JSON.parse(stdout) as UsageOutput);
}
