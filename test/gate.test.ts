/**
 * storygate test suite.
 *
 * Runs against temp bundle directories under the OS temp dir.
 * Command criteria are exercised with a fake executor (which
 * records the command strings it receives) and, for the shell
 * proof, with the real default executor on `exit 0` / `exit 3`.
 * A registration-integrity test spawns the built server
 * (dist/cli.js) over stdio and deep-compares its tools/list
 * against the parity fixture.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { callTool, shellExecutor, TOOL_DEFS } from "../src/gate.js";
import type { Executor, ToolResult } from "../src/types.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(
  here,
  "..",
  "..",
  "..",
  "harness",
  "fixtures",
  "linebreak-gate-tools-original.json",
);

function skipWithoutFixture(t: { skip: (msg?: string) => void }): boolean {
  if (!existsSync(fixturePath)) {
    t.skip("parity fixture lives in the build harness, not the repo tree");
    return true;
  }
  return false;
}

const BUNDLE = {
  approved_by: "rene",
  approved_at: "2026-12-15T00:00:00Z",
  signature: "sig-abc",
  stories: [
    {
      id: "s1",
      title: "First story",
      criteria: [
        { id: "c-build", kind: "build", text: "It builds", command: "make build" },
        { id: "c-manual", kind: "manual", text: "Reviewed by a human" },
      ],
    },
    {
      id: "s2",
      title: "Second story",
      criteria: [
        { id: "c-cmd", kind: "command", text: "Lint passes", command: "run-lint" },
        { id: "c-nocmd", kind: "tests", text: "Tests pass" },
      ],
    },
  ],
};

function makeSpecDir(bundle: unknown = BUNDLE): string {
  const dir = mkdtempSync(join(tmpdir(), "storygate-spec-"));
  writeFileSync(join(dir, "bundle.json"), JSON.stringify(bundle, null, 2) + "\n");
  return dir;
}

function bundleHash(dir: string): string {
  return createHash("sha256")
    .update(readFileSync(join(dir, "bundle.json")))
    .digest("hex");
}

function payload(result: ToolResult): Record<string, unknown> {
  const content = result.content as Array<{ type: string; text: string }>;
  return JSON.parse(content[0].text) as Record<string, unknown>;
}

/** Fake executor: records commands, exits 0 only for commands in `passing`. */
function fakeExecutor(passing: string[], seen: string[]): Executor {
  return async (command: string) => {
    seen.push(command);
    return { code: passing.includes(command) ? 0 : 7 };
  };
}

test("registration integrity: TOOL_DEFS deep-equal the fixture's 6 tools", (t) => {
  if (skipWithoutFixture(t)) return;
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as {
    tools: unknown;
  };
  assert.deepEqual(TOOL_DEFS, fixture.tools);
});

test("list_stories / get_story / spec_status serve the bundle; bundle bytes unchanged", async () => {
  const dir = makeSpecDir();
  const before = bundleHash(dir);

  const list = payload(await callTool("list_stories", {}, { specDir: dir }));
  assert.equal(list.bundle_present, true);
  const stories = list.stories as Array<Record<string, unknown>>;
  assert.equal(stories.length, 2);
  assert.equal(stories[0].id, "s1");
  assert.equal(stories[0].criteria_count, 2);
  assert.equal(stories[0].status, null);
  assert.equal(bundleHash(dir), before);

  const story = payload(
    await callTool("get_story", { story_id: "s1" }, { specDir: dir }),
  );
  assert.equal(story.title, "First story");
  assert.equal((story.criteria as unknown[]).length, 2);
  assert.equal(bundleHash(dir), before);

  const status = payload(await callTool("spec_status", {}, { specDir: dir }));
  assert.equal(status.bundle_present, true);
  assert.equal(status.approved_by, "rene");
  assert.equal(status.signature, "sig-abc");
  assert.equal(status.signed, true);
  assert.equal(bundleHash(dir), before);
});

test("missing bundle: list/spec_status report bundle_present false, others are honest errors, nothing fabricated", async () => {
  const dir = mkdtempSync(join(tmpdir(), "storygate-empty-"));

  const list = await callTool("list_stories", {}, { specDir: dir });
  assert.notEqual(list.isError, true);
  assert.deepEqual(payload(list), { bundle_present: false, stories: [] });

  const status = payload(await callTool("spec_status", {}, { specDir: dir }));
  assert.deepEqual(status, { bundle_present: false });

  for (const [name, args] of [
    ["get_story", { story_id: "s1" }],
    ["next_story", {}],
    ["check_story", { story_id: "s1" }],
    ["set_story_status", { story_id: "s1", status: "started" }],
  ] as Array<[string, Record<string, unknown>]>) {
    const result = await callTool(name, args, { specDir: dir });
    assert.equal(result.isError, true, `${name} must error with no bundle`);
  }
  assert.equal(existsSync(join(dir, ".storygate-state.json")), false);
});

test("set_story_status writes only the state file; next_story follows bundle order and done", async () => {
  const dir = makeSpecDir();
  const before = bundleHash(dir);

  let next = payload(await callTool("next_story", {}, { specDir: dir }));
  assert.equal((next.next_story as Record<string, unknown>).id, "s1");

  const recorded = payload(
    await callTool(
      "set_story_status",
      { story_id: "s1", status: "done" },
      { specDir: dir },
    ),
  );
  assert.equal(recorded.recorded, true);
  assert.equal(bundleHash(dir), before, "bundle bytes must not change");

  const state = JSON.parse(
    readFileSync(join(dir, ".storygate-state.json"), "utf8"),
  ) as { statuses: Record<string, string> };
  assert.deepEqual(state, { statuses: { s1: "done" } });

  next = payload(await callTool("next_story", {}, { specDir: dir }));
  assert.equal((next.next_story as Record<string, unknown>).id, "s2");

  await callTool(
    "set_story_status",
    { story_id: "s2", status: "done" },
    { specDir: dir },
  );
  next = payload(await callTool("next_story", {}, { specDir: dir }));
  assert.equal(next.next_story, null);
  assert.equal(bundleHash(dir), before);
});

test("check_story: fake executor receives bundle commands; exit code decides pass/fail; bundle unchanged", async () => {
  const dir = makeSpecDir();
  const before = bundleHash(dir);
  const seen: string[] = [];
  const result = payload(
    await callTool(
      "check_story",
      { story_id: "s2" },
      { specDir: dir, executor: fakeExecutor(["run-lint"], seen) },
    ),
  );
  assert.deepEqual(seen, ["run-lint"]);
  const criteria = result.criteria as Array<Record<string, unknown>>;
  assert.equal(criteria[0].status, "satisfied");
  assert.equal(criteria[1].status, "error", "machine criterion with no command is an honest error, never a pass");
  assert.equal(result.verdict, "fail");
  assert.equal(bundleHash(dir), before);

  const seen2: string[] = [];
  const failing = payload(
    await callTool(
      "check_story",
      { story_id: "s2" },
      { specDir: dir, executor: fakeExecutor([], seen2) },
    ),
  );
  assert.equal(
    (failing.criteria as Array<Record<string, unknown>>)[0].status,
    "failed",
  );
  assert.equal(bundleHash(dir), before);
});

test("check_story: manual criterion satisfied iff its sign-off file exists", async () => {
  const dir = makeSpecDir();
  const before = bundleHash(dir);
  const seen: string[] = [];
  const deps = { specDir: dir, executor: fakeExecutor(["make build"], seen) };

  let result = payload(await callTool("check_story", { story_id: "s1" }, deps));
  let criteria = result.criteria as Array<Record<string, unknown>>;
  assert.equal(criteria[0].status, "satisfied");
  assert.equal(criteria[1].status, "needs_signoff");
  assert.equal(result.verdict, "fail");

  mkdirSync(join(dir, "signoffs"), { recursive: true });
  writeFileSync(
    join(dir, "signoffs", "c-manual.json"),
    JSON.stringify({ approver: "rene", note: "looked right" }),
  );
  result = payload(await callTool("check_story", { story_id: "s1" }, deps));
  criteria = result.criteria as Array<Record<string, unknown>>;
  assert.equal(criteria[1].status, "satisfied");
  assert.equal(result.verdict, "pass");
  assert.equal(bundleHash(dir), before);
});

test("check_story: real shell executor passes on exit 0 and fails on non-zero exit", async () => {
  const bundle = {
    approved_by: null,
    approved_at: null,
    signature: null,
    stories: [
      {
        id: "sh",
        title: "Shell story",
        criteria: [
          { id: "ok", kind: "command", text: "exits zero", command: "exit 0" },
          { id: "bad", kind: "command", text: "exits three", command: "exit 3" },
        ],
      },
    ],
  };
  const dir = makeSpecDir(bundle);
  const result = payload(
    await callTool("check_story", { story_id: "sh" }, { specDir: dir }),
  );
  const criteria = result.criteria as Array<Record<string, unknown>>;
  assert.equal(criteria[0].status, "satisfied");
  assert.equal(criteria[1].status, "failed");
  assert.equal(result.verdict, "fail");
  assert.deepEqual(await shellExecutor("exit 0"), { code: 0 });
  assert.deepEqual(await shellExecutor("exit 3"), { code: 3 });
});

test("unknown story ids are honest errors, never fabricated stories", async () => {
  const dir = makeSpecDir();
  for (const name of ["get_story", "check_story"] as const) {
    const result = await callTool(name, { story_id: "nope" }, { specDir: dir });
    assert.equal(result.isError, true);
  }
});

test("served tools/list over stdio deep-equals the fixture (spawned dist/cli.js)", async (t) => {
  if (skipWithoutFixture(t)) return;
  const cliPath = join(here, "..", "dist", "cli.js");
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as {
    tools: unknown;
  };
  const tools = await new Promise<unknown>((resolve, reject) => {
    const proc = spawn(process.execPath, [cliPath, "mcp"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let buf = "";
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error("timed out waiting for tools/list"));
    }, 20000);
    proc.stdout.on("data", (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      for (const line of buf.split("\n")) {
        if (!line.trim().startsWith("{")) continue;
        let msg: { id?: number; result?: { tools?: unknown } };
        try {
          msg = JSON.parse(line) as typeof msg;
        } catch {
          continue;
        }
        if (msg.id === 2 && msg.result) {
          clearTimeout(timer);
          proc.kill();
          resolve(msg.result.tools);
          return;
        }
      }
    });
    proc.on("error", reject);
    const send = (obj: unknown) => proc.stdin.write(JSON.stringify(obj) + "\n");
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "storygate-test", version: "0.0.0" },
      },
    });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  });
  assert.deepEqual(tools, fixture.tools);
});
