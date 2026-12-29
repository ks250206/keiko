import { chromium } from "playwright";
import { expect } from "playwright/test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { serve } from "./fixture.mjs";

// Visit and Url use root-relative paths. Reject input that URL normalization
// would silently discard, such as a path, credentials, or an empty query.
function externalOrigin(value) {
  if (typeof value !== "string" || !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value)) {
    throw new Error("Expected --base-url to be an HTTP(S) origin without credentials, path, query or fragment");
  }
  const url = URL.parse(value);
  if (!url || !url.hostname || /:\/?$/.test(value) || url.port === "0") {
    throw new Error("Invalid --base-url host or port");
  }
  return url.origin;
}

// Shiki's JS output represents enum cases as { tag, value }.
function locate(page, { tag, value }) {
  switch (tag) {
    case "Role": return page.getByRole(value[0], { name: value[1], exact: true });
    case "Label": return page.getByLabel(value, { exact: true });
    case "Text": return page.getByText(value, { exact: true });
    default: throw new Error("Unknown locator " + tag);
  }
}

function operation(page, origin, { tag, value }, timeout) {
  if (tag === "Visit" || tag === "Url") {
    const url = new URL(value, origin);
    if (url.origin !== origin) throw new Error("Expected a local URL");
    return {
      expected: url.href,
      run: async () => {
        if (tag === "Url") return expect(page).toHaveURL(url.href, { timeout });
        const response = await page.goto(url.href, { timeout });
        if (response && !response.ok()) throw new Error("HTTP " + response.status());
      },
      actual: () => page.url(),
    };
  }
  const [target, argument] = Array.isArray(value) ? value : [value];
  const locator = locate(page, target);
  const actions = {
    Click: ["clickable", () => locator.click({ timeout })],
    Fill: [argument, () => locator.fill(argument, { timeout })],
    Press: ["press " + argument, () => locator.press(argument, { timeout })],
    Visible: ["visible", () => expect(locator).toBeVisible({ timeout })],
    Value: [argument, () => expect(locator).toHaveValue(argument, { timeout })],
  };
  const [expected, run] = actions[tag];
  return {
    target, expected, run,
    async actual() {
      const count = await locator.count();
      if (!count) return "not found";
      if (count !== 1) return count + " matches";
      if (tag === "Value" || tag === "Fill") return locator.inputValue({ timeout: 500 });
      if (!(await locator.isVisible())) return "hidden";
      if (tag !== "Visible" && !(await locator.isEnabled({ timeout: 500 }))) return "disabled";
      return "visible";
    },
  };
}

async function capture(page, directory, record) {
  const stem = "case-" + record.caseNumber;
  record.screenshot = stem + ".png";
  try {
    await page.screenshot({ path: join(directory, record.screenshot), fullPage: true, timeout: 5000 });
  } catch (error) {
    record.screenshot = null;
    record.captureError = error.message;
  }
  const path = join(directory, stem + ".json");
  await writeFile(path, JSON.stringify(record, null, 2) + "\n");
  return path;
}

async function runCase(context, origin, scenario, caseNumber, directory) {
  const page = await context.newPage();
  const timeout = Number(scenario.timeout_ms);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) {
    throw new Error("Invalid step timeout");
  }
  for (const [index, step] of scenario.steps.entries()) {
    const op = operation(page, origin, step, timeout);
    try {
      await op.run();
    } catch (error) {
      // Inspect the current page before teardown, without starting a new retry.
      let actual;
      try { actual = await op.actual(); } catch { actual = "unavailable"; }
      const record = {
        scenario: scenario.name, caseNumber, step: index + 1, operation: step.tag,
        target: op.target, timeoutMs: timeout, expected: op.expected, actual,
        url: page.url(), error: stripVTControlCharacters(error.message),
      };
      const path = await capture(page, await directory(), record);
      console.error("FAIL", scenario.name, "step", record.step, step.tag,
        "expected", JSON.stringify(op.expected), "received", JSON.stringify(actual), path);
      return false;
    }
  }
  console.log("PASS", scenario.name);
  return true;
}

export async function run(suite, { baseUrl, output = "keiko-results", headed = false } = {}) {
  if (!suite?.scenarios?.length) throw new Error("Expected a nonempty keiko.Suite");
  if (baseUrl === undefined && !suite.directory?.trim()) {
    throw new Error("This suite requires --base-url (JavaScript: baseUrl)");
  }
  let artifacts;
  async function directory() {
    if (!artifacts) {
      await mkdir(output, { recursive: true });
      artifacts = await mkdtemp(join(output, "run-"));
    }
    return artifacts;
  }
  const app = baseUrl === undefined ? await serve(suite.directory) : null;
  const origin = app ? app.origin : externalOrigin(baseUrl);
  console.log(app ? "Serving" : "Using", origin);
  try {
    const browser = await chromium.launch({
      headless: !headed, executablePath: process.env.CHROMIUM_PATH,
    });
    let failed = 0;
    try {
      for (const [index, scenario] of suite.scenarios.entries()) {
        const context = await browser.newContext();
        try {
          if (!await runCase(context, origin, scenario, index + 1, directory)) failed++;
        } finally {
          await context.close();
        }
      }
    } finally {
      await browser.close();
    }
    console.log(suite.scenarios.length - failed, "passed,", failed, "failed");
    return failed;
  } finally {
    if (app) await app.close();
  }
}
