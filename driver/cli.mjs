import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";
import { run } from "./chromium.mjs";

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      suite: { type: "string", default: "suite" },
      "base-url": { type: "string" },
      output: { type: "string" },
      headed: { type: "boolean" },
    },
  });
  if (positionals.length !== 1) {
    throw new Error("Usage: node driver/cli.mjs tests.shiki [--base-url ORIGIN] [--suite NAME] [--output DIR] [--headed]");
  }
  const temp = await mkdtemp(join(tmpdir(), "keiko-"));
  try {
    const file = join(temp, "suite.mjs");
    await promisify(execFile)("shiki", ["build", resolve(positionals[0]), "--target", "js", "-o", file]);
    const module = await import(pathToFileURL(file).href);
    const build = module[values.suite];
    if (typeof build !== "function") throw new Error("Missing public suite function " + values.suite);
    const failures = await run(build(), {
      baseUrl: values["base-url"], output: values.output, headed: values.headed,
    });
    return failures ? 1 : 0;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error("Keiko:", error.message);
  process.exitCode = 2;
}
