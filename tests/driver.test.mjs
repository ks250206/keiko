import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const fixture = "examples/booking/src/lib.shiki";

async function execute(t, suite, expectedExit) {
  const parent = process.env.KEIKO_TEST_OUTPUT ?? tmpdir();
  const output = await mkdtemp(join(parent, "keiko-" + suite + "-"));
  if (!process.env.KEIKO_TEST_OUTPUT) t.after(() => rm(output, { recursive: true, force: true }));
  const args = ["driver/cli.mjs", fixture, "--suite", suite, "--output", output];
  const result = await promisify(execFile)(process.execPath, args, { timeout: 60000 })
    .catch(error => error);
  assert.equal(result.code ?? 0, expectedExit, result.stdout + result.stderr);
  assert.ok(!result.killed, "driver must shut down on its own");
  return { output, ...result };
}

async function assertServerStopped(stdout) {
  const origin = stdout.match(/Serving (http:\/\/127\.0\.0\.1:\d+)/)[1];
  const probe = createServer();
  probe.listen(Number(new URL(origin).port), "127.0.0.1");
  await once(probe, "listening");
  probe.close();
  return origin;
}

test("a delayed list update passes and the next context is empty", async t => {
  const run = await execute(t, "suite", 0);
  assert.match(run.stdout, /PASS register a booking/);
  assert.match(run.stdout, /PASS next context starts empty/);
  assert.match(run.stdout, /2 passed, 0 failed/);
  assert.deepEqual(await readdir(run.output), []);
  await assertServerStopped(run.stdout);
});

test("exit 1 with evidence for each failure, isolation and teardown", async t => {
  const run = await execute(t, "failures", 1);
  assert.match(run.stdout, /PASS next context starts empty/);
  assert.match(run.stdout, /1 passed, 3 failed/);
  const origin = await assertServerStopped(run.stdout);
  const entries = await readdir(run.output);
  assert.equal(entries.length, 1);
  const dir = join(run.output, entries[0]);
  assert.equal((await readdir(dir)).length, 6);
  for (const [number, operation, expected, actual] of [
    [1, "Visible", "visible", "not found"],
    [3, "Value", "夕会", "朝会"],
    [4, "Url", origin + "/#other", origin + "/"],
  ]) {
    const record = JSON.parse(await readFile(join(dir, "case-" + number + ".json"), "utf8"));
    assert.deepEqual([record.caseNumber, record.operation, record.expected, record.actual],
      [number, operation, expected, actual]);
    assert.ok(record.step > 0 && record.timeoutMs === 1200);
    assert.match(record.error, /1200ms/);
    assert.equal(record.screenshot, "case-" + number + ".png");
    const image = await readFile(join(dir, record.screenshot));
    assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.ok(image.readUInt32BE(16) > 0 && image.readUInt32BE(20) > 0);
  }
});

test("a missing suite is a setup error, not a passing empty run", async t => {
  const run = await execute(t, "missing", 2);
  assert.match(run.stderr, /Missing public suite function missing/);
  assert.doesNotMatch(run.stdout, /Serving/);
});
