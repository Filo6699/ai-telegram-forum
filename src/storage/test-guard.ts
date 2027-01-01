import { tmpdir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";

const TEST_FILE = /\.test\.[cm]?[jt]s$/;

/** True under `node --test` (any isolation mode) and for a test file run directly. */
export function isTestProcess(
  env: Record<string, string | undefined> = process.env,
  argv: readonly string[] = process.argv,
  execArgv: readonly string[] = process.execArgv,
): boolean {
  return env.NODE_TEST_CONTEXT !== undefined || execArgv.includes("--test") || TEST_FILE.test(argv[1] ?? "");
}

/** Tests may only touch an in-memory database or one under the temp directory. */
export function assertTestDatabase(dbPath: string, testing = isTestProcess()): void {
  if (!testing || dbPath === ":memory:") return;
  const inside = relative(resolve(tmpdir()), resolve(dbPath));
  if (inside && !inside.startsWith("..") && !isAbsolute(inside)) return;
  throw new Error(
    `Refusing to open ${dbPath} from a test. Run \`npm test\`, or one file with: ` +
    "node --test --import tsx --import ./test/setup-env.ts test/<name>.test.ts",
  );
}
