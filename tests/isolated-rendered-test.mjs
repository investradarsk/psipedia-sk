import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const exec = promisify(execFile);
const childKey = "PSIPEDIA_RSC_ISOLATED_CASE";

// Keep each real server-bundle case in its own Node process. Cache-busting
// imports in one process can share React internals while creating distinct
// RSC renderers. A fresh process also isolates fixtures, env and auth caches.
// The original test body and assertions run unchanged; a missing or skipped
// child test must not turn into a passing parent test.
export function isolatedRenderedTest(fileUrl, name, run) {
  if (process.env[childKey] !== undefined) {
    if (process.env[childKey] === name) return test(name, async (t) => {
      await run(t);
      process.stdout.write("PSIPEDIA_RSC_CASE_PASSED\n");
    });
    return;
  }
  return test(name, async () => {
    const env = { ...process.env, [childKey]: name };
    delete env.NODE_TEST_CONTEXT;
    const pattern = "^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$";
    const args = [...process.execArgv, "--test", "--test-name-pattern", pattern,
      "--test-reporter=tap", fileURLToPath(fileUrl)];
    let stdout;
    try {
      ({ stdout } = await exec(process.execPath, args, { env, maxBuffer: 8 * 1024 * 1024 }));
    } catch (error) {
      throw new Error("Isolated RSC case failed: " + name + "\n" +
        (error.stdout ?? "") + "\n" + (error.stderr ?? ""), { cause: error });
    }
    if (!stdout.includes("PSIPEDIA_RSC_CASE_PASSED") || !/^# pass 1$/m.test(stdout))
      throw new Error("Isolated RSC case did not execute exactly once: " + name + "\n" + stdout);
  });
}
