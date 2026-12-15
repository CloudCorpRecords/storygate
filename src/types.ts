/**
 * storygate types.
 *
 * storygate is a local MCP server over an approved
 * acceptance-criteria bundle at `.linebreak/spec/` (override:
 * STORYGATE_SPEC_DIR). The bundle file is read-only to every
 * tool (PINNED INVARIANT: no tool ever writes, edits, or
 * invalidates the bundle); local working state lives in a
 * separate file, `.storygate-state.json`, inside the bundle
 * directory.
 */

export interface ToolDef {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  [key: string]: unknown;
}

export type ToolArgs = Record<string, unknown>;

export interface ToolResult {
  content?: unknown;
  isError?: boolean;
  [key: string]: unknown;
}

export type CriterionKind = "build" | "tests" | "command" | "manual";

export interface Criterion {
  id: string;
  kind: CriterionKind;
  text: string;
  command?: string;
}

export interface Story {
  id: string;
  title: string;
  criteria: Criterion[];
}

export interface Bundle {
  approved_by: string | null;
  approved_at: string | null;
  signature: string | null;
  stories: Story[];
}

/** Result of running one command string through an executor. */
export interface ExecOutcome {
  code: number;
}

/**
 * Injectable command executor. The default implementation runs
 * the command string through a shell (`/bin/sh -c` semantics via
 * node:child_process exec); tests inject a fake so no real shell
 * runs except where a test explicitly exercises the default.
 */
export type Executor = (command: string) => Promise<ExecOutcome>;

export interface GateDeps {
  /** Bundle directory. Defaults to env STORYGATE_SPEC_DIR or `<cwd>/.linebreak/spec`. */
  specDir?: string;
  /** Environment (STORYGATE_SPEC_DIR). Defaults to process.env. */
  env?: Record<string, string | undefined>;
  /** Command executor for check_story. Defaults to the shell executor. */
  executor?: Executor;
}
