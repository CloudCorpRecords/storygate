/**
 * storygate core: the local spec gate over `.linebreak/spec/`.
 *
 * Six tools serve an approved bundle (bundle.json):
 * list_stories, get_story, next_story, set_story_status,
 * check_story, spec_status.
 *
 * PINNED INVARIANT: no tool ever writes, edits, or invalidates
 * the bundle file. The only file any tool writes is the
 * server's own state file, `.storygate-state.json`, in the
 * bundle directory (set_story_status only).
 *
 * check_story evaluates a story's criteria with the same
 * evaluation engine CI runs: criteria of kind build, tests, or
 * command execute the command string the bundle itself supplies
 * (through a shell, via the injectable executor); a manual
 * criterion is satisfied iff its sign-off file exists at
 * `signoffs/<criterion_id>.json`.
 */
import { exec } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  Bundle,
  Criterion,
  Executor,
  GateDeps,
  Story,
  ToolDef,
  ToolResult,
} from "./types.js";

export const VERSION = "0.1.0";

/** The six tools, served verbatim for tools/list (fixture parity). */
export const TOOL_DEFS: ToolDef[] = [
  {
    name: "list_stories",
    description:
      "List the stories in the approved acceptance-criteria bundle (.linebreak/spec/), with their criteria counts and local state.",
    inputSchema: { properties: {}, type: "object" },
  },
  {
    name: "get_story",
    description:
      "Read one story's criteria as agent context, before code is written.",
    inputSchema: {
      properties: {
        story_id: { description: "The story identifier", type: "string" },
      },
      required: ["story_id"],
      type: "object",
    },
  },
  {
    name: "next_story",
    description:
      "Return the next story to work on from the approved bundle, following the bundle order and local state.",
    inputSchema: { properties: {}, type: "object" },
  },
  {
    name: "set_story_status",
    description:
      "Record a story's local working status (e.g. started). Local state only: this never edits or invalidates an approved criterion.",
    inputSchema: {
      properties: {
        status: {
          description: "The local status to record for the story",
          type: "string",
        },
        story_id: { description: "The story identifier", type: "string" },
      },
      required: ["story_id", "status"],
      type: "object",
    },
  },
  {
    name: "check_story",
    description:
      "Evaluate one story's criteria with the same evaluation engine CI runs, scoped to that story.",
    inputSchema: {
      properties: {
        story_id: { description: "The story identifier", type: "string" },
      },
      required: ["story_id"],
      type: "object",
    },
  },
  {
    name: "spec_status",
    description: "Report the bundle's approval and offline signature state.",
    inputSchema: { properties: {}, type: "object" },
  },
];

export const TOOL_NAMES: string[] = TOOL_DEFS.map((t) => t.name);

export function isKnownTool(name: string): boolean {
  return TOOL_NAMES.includes(name);
}

/** Resolve the bundle directory: explicit dep, env override, else `<cwd>/.linebreak/spec`. */
export function resolveSpecDir(deps: GateDeps = {}): string {
  if (deps.specDir) return deps.specDir;
  const env = deps.env ?? process.env;
  const override = env.STORYGATE_SPEC_DIR;
  if (override && override.length > 0) return override;
  return join(process.cwd(), ".linebreak", "spec");
}

export function bundlePath(specDir: string): string {
  return join(specDir, "bundle.json");
}

export function statePath(specDir: string): string {
  return join(specDir, ".storygate-state.json");
}

export function signoffPath(specDir: string, criterionId: string): string {
  return join(specDir, "signoffs", `${criterionId}.json`);
}

/** Load the bundle, or null when no bundle file exists. Throws on unreadable/invalid bundle JSON. */
export function loadBundle(specDir: string): Bundle | null {
  const path = bundlePath(specDir);
  if (!existsSync(path)) return null;
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`bundle at ${path} is not a JSON object`);
  }
  const b = parsed as Record<string, unknown>;
  const stories = Array.isArray(b.stories) ? (b.stories as Story[]) : [];
  return {
    approved_by: typeof b.approved_by === "string" ? b.approved_by : null,
    approved_at: typeof b.approved_at === "string" ? b.approved_at : null,
    signature: typeof b.signature === "string" ? b.signature : null,
    stories,
  };
}

/** Read local state ({statuses}); empty when the state file does not exist yet. */
export function readState(specDir: string): { statuses: Record<string, string> } {
  const path = statePath(specDir);
  if (!existsSync(path)) return { statuses: {} };
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { statuses: {} };
  }
  const statuses = (parsed as Record<string, unknown>).statuses;
  if (typeof statuses !== "object" || statuses === null || Array.isArray(statuses)) {
    return { statuses: {} };
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(statuses as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
  }
  return { statuses: out };
}

/** Write local state. This is the ONLY write any tool performs, and never touches bundle.json. */
export function writeState(
  specDir: string,
  state: { statuses: Record<string, string> },
): void {
  writeFileSync(statePath(specDir), JSON.stringify(state, null, 2) + "\n", "utf8");
}

/**
 * Default executor: run the bundle-supplied command string
 * through a shell and report its exit code. A spawn failure is
 * reported as exit code 1 with the error carried by the caller.
 */
export const shellExecutor: Executor = (command: string) =>
  new Promise((resolve) => {
    exec(command, { shell: "/bin/sh" }, (error) => {
      if (!error) {
        resolve({ code: 0 });
        return;
      }
      const code = (error as { code?: unknown }).code;
      resolve({ code: typeof code === "number" ? code : 1 });
    });
  });

function textResult(payload: unknown, isError = false): ToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

function errorResult(message: string): ToolResult {
  return {
    content: [{ type: "text", text: `storygate error: ${message}` }],
    isError: true,
  };
}

function findStory(bundle: Bundle, storyId: string): Story | undefined {
  return bundle.stories.find((s) => s.id === storyId);
}

function requireStoryId(args: Record<string, unknown>): string | null {
  return typeof args.story_id === "string" && args.story_id.length > 0
    ? args.story_id
    : null;
}

export interface CriterionOutcome {
  id: string;
  kind: string;
  text: string;
  status: "satisfied" | "failed" | "needs_signoff" | "error";
  detail: string;
}

/** Evaluate one criterion. Machine kinds run their command; manual checks the sign-off file. */
export async function evaluateCriterion(
  specDir: string,
  criterion: Criterion,
  executor: Executor,
): Promise<CriterionOutcome> {
  const base = { id: criterion.id, kind: criterion.kind, text: criterion.text };
  if (criterion.kind === "manual") {
    return existsSync(signoffPath(specDir, criterion.id))
      ? { ...base, status: "satisfied", detail: "sign-off file exists" }
      : {
          ...base,
          status: "needs_signoff",
          detail: `no sign-off file at signoffs/${criterion.id}.json`,
        };
  }
  if (
    criterion.kind === "build" ||
    criterion.kind === "tests" ||
    criterion.kind === "command"
  ) {
    if (!criterion.command) {
      return {
        ...base,
        status: "error",
        detail: "machine criterion has no command; cannot evaluate",
      };
    }
    const outcome = await executor(criterion.command);
    return outcome.code === 0
      ? { ...base, status: "satisfied", detail: `command exited 0: ${criterion.command}` }
      : { ...base, status: "failed", detail: `command exited ${outcome.code}: ${criterion.command}` };
  }
  return { ...base, status: "error", detail: `unknown criterion kind: ${String(criterion.kind)}` };
}

/**
 * Dispatch one tools/call. Exported so the MCP layer and the
 * CLI share exactly one implementation, and tests can drive it
 * with a temp bundle directory and a fake executor.
 */
export async function callTool(
  name: string,
  args: Record<string, unknown>,
  deps: GateDeps = {},
): Promise<ToolResult> {
  const specDir = resolveSpecDir(deps);
  const executor = deps.executor ?? shellExecutor;

  let bundle: Bundle | null;
  try {
    bundle = loadBundle(specDir);
  } catch (err) {
    return errorResult(
      `bundle at ${bundlePath(specDir)} could not be read: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  switch (name) {
    case "list_stories": {
      if (!bundle) return textResult({ bundle_present: false, stories: [] });
      const { statuses } = readState(specDir);
      return textResult({
        bundle_present: true,
        stories: bundle.stories.map((s) => ({
          id: s.id,
          title: s.title,
          criteria_count: s.criteria.length,
          status: statuses[s.id] ?? null,
        })),
      });
    }
    case "get_story": {
      if (!bundle) return errorResult("no bundle present");
      const storyId = requireStoryId(args);
      if (!storyId) return errorResult("get_story requires a story_id string");
      const story = findStory(bundle, storyId);
      if (!story) return errorResult(`no story with id ${storyId} in the bundle`);
      const { statuses } = readState(specDir);
      return textResult({ ...story, status: statuses[story.id] ?? null });
    }
    case "next_story": {
      if (!bundle) return errorResult("no bundle present");
      const { statuses } = readState(specDir);
      const next = bundle.stories.find((s) => statuses[s.id] !== "done");
      if (!next) return textResult({ next_story: null, note: "all stories are done" });
      return textResult({
        next_story: { id: next.id, title: next.title, criteria_count: next.criteria.length },
        status: statuses[next.id] ?? null,
      });
    }
    case "set_story_status": {
      if (!bundle) return errorResult("no bundle present");
      const storyId = requireStoryId(args);
      const status = typeof args.status === "string" ? args.status : null;
      if (!storyId || status === null) {
        return errorResult("set_story_status requires story_id and status strings");
      }
      if (!findStory(bundle, storyId)) {
        return errorResult(`no story with id ${storyId} in the bundle`);
      }
      const state = readState(specDir);
      state.statuses[storyId] = status;
      writeState(specDir, state);
      return textResult({ story_id: storyId, status, recorded: true });
    }
    case "check_story": {
      if (!bundle) return errorResult("no bundle present");
      const storyId = requireStoryId(args);
      if (!storyId) return errorResult("check_story requires a story_id string");
      const story = findStory(bundle, storyId);
      if (!story) return errorResult(`no story with id ${storyId} in the bundle`);
      const outcomes: CriterionOutcome[] = [];
      for (const criterion of story.criteria) {
        outcomes.push(await evaluateCriterion(specDir, criterion, executor));
      }
      const verdict = outcomes.every((o) => o.status === "satisfied")
        ? "pass"
        : "fail";
      return textResult({ story_id: story.id, criteria: outcomes, verdict });
    }
    case "spec_status": {
      if (!bundle) return textResult({ bundle_present: false });
      return textResult({
        bundle_present: true,
        approved_by: bundle.approved_by,
        approved_at: bundle.approved_at,
        signature: bundle.signature,
        signed: bundle.signature !== null,
        story_count: bundle.stories.length,
      });
    }
    default:
      return errorResult(`unknown tool: ${name}`);
  }
}
