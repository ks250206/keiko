import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { createServer as httpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { run } from "../driver/chromium.mjs";

const fixture = "examples/booking/src/lib.shiki";
const external = "examples/booking/src/external.shiki";

async function execute(t, suite, expectedExit, { source = fixture, baseUrl } = {}) {
  const parent = process.env.KEIKO_TEST_OUTPUT ?? tmpdir();
  const output = await mkdtemp(join(parent, "keiko-" + suite + "-"));
  if (!process.env.KEIKO_TEST_OUTPUT) t.after(() => rm(output, { recursive: true, force: true }));
  const args = ["driver/cli.mjs", source, "--suite", suite, "--output", output];
  if (baseUrl !== undefined) args.push("--base-url", baseUrl);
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

async function startApp(t) {
  const app = spawn(process.execPath, ["examples/booking/server.mjs"], { stdio: ["ignore", "pipe", "inherit"] });
  const closed = once(app, "exit");
  t.after(async () => {
    app.kill();
    await closed;
  });
  const [line] = await Promise.race([
    once(app.stdout, "data", { signal: AbortSignal.timeout(10000) }),
    closed.then(() => { throw new Error("Booking server exited before startup"); }),
  ]);
  return line.toString().trim();
}

for (const [suite, exit] of [["suite", 0], ["failures", 1]]) {
  test("external server keeps bookings and survives exit " + exit, async t => {
    const origin = await startApp(t);
    const { output, stdout } = await execute(t, suite, exit, { source: external, baseUrl: origin + "/" });
    assert.ok(stdout.includes("Using " + origin + "\n"));
    assert.doesNotMatch(stdout, /Serving /);
    assert.match(stdout, /PASS fresh browser, shared bookings/);
    assert.deepEqual(await (await fetch(origin + "/api/bookings")).json(), ["企画会議"]);
    const entries = await readdir(output);
    if (exit === 0) {
      assert.match(stdout, /PASS save and reload/);
      assert.deepEqual(entries, []);
    } else {
      assert.equal(entries.length, 1);
      const dir = join(output, entries[0]);
      const record = JSON.parse(await readFile(join(dir, "case-1.json")));
      assert.equal(record.url, origin + "/bookings");
      assert.equal(record.target.value, "未登録");
      assert.equal(record.actual, "not found");
      assert.equal(record.screenshot, "case-1.png");
      assert.ok((await readFile(join(dir, record.screenshot))).length > 0);
    }
  });
}

test("CLI rejects a non-origin and never falls back to serving files", async t => {
  const result = await execute(t, "suite", 2, { baseUrl: "https://example.org/subdir" });
  assert.match(result.stderr, /--base-url.*origin/);
  assert.doesNotMatch(result.stdout, /Serving/);
});

function plan(...steps) {
  return { scenarios: [{ name: "navigation", timeout_ms: 1500, steps }] };
}

test("external suites require a valid HTTP(S) origin", async () => {
  const suite = plan({ tag: "Visit", value: "/" });
  await assert.rejects(run(suite), /requires --base-url/);
  for (const baseUrl of ["", "localhost:8080", "file:///tmp", "https://", "https://a:b@example.org",
    "https://example.org:65536", "https://example.org?", "https://example.org/#section",
    "http://example.org/path/..", "http://example.org:0"]) {
    await assert.rejects(run(suite, { baseUrl }), /--base-url/);
  }
});

test("run overrides a missing static directory and preserves the origin boundary", async t => {
  const baseUrl = await startApp(t);
  const steps = plan({ tag: "Visit", value: "/" }, { tag: "Url", value: "/" });
  assert.equal(await run({ ...steps, directory: "does-not-exist" }, { baseUrl }), 0);
  for (const tag of ["Visit", "Url"]) {
    await assert.rejects(run(plan({ tag, value: "//example.org/" }), { baseUrl }), /Expected a local URL/);
  }
});

test("an unresponsive server triggers the scenario navigation timeout", async t => {
  const server = httpServer(() => {}).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, "listening");
  const baseUrl = "http://127.0.0.1:" + server.address().port;
  const output = await mkdtemp(join(tmpdir(), "keiko-timeout-"));
  t.after(() => rm(output, { recursive: true, force: true }));
  const suite = plan({ tag: "Visit", value: "/" });
  assert.equal(await run(suite, { baseUrl, output }), 1);
  const [dir] = await readdir(output);
  const record = JSON.parse(await readFile(join(output, dir, "case-1.json")));
  assert.equal(record.operation, "Visit");
  assert.equal(record.expected, baseUrl + "/");
  assert.match(record.error, /Timeout 1500ms/);
});
