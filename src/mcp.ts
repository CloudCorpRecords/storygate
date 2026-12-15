/**
 * storygate MCP server. Tools: the six spec-gate tools over
 * the local `.linebreak/spec/` bundle (see gate.ts).
 *
 * This file uses the low-level Server API rather than
 * McpServer: the high-level helper rebuilds schemas from zod
 * and rewrites what is served, which would break exact parity
 * with the fixture tools/list. Here tools/list is answered
 * from the core's literal definitions, and every tools/call
 * is dispatched to the local gate implementation.
 *
 * Disclosure (GATE-POLICY class 11, local task-runner):
 * check_story runs local commands from the bundle — the
 * bundle-supplied command strings for build/tests/command
 * criteria are executed on this machine. That execution is
 * the tool's documented purpose.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { callTool, isKnownTool, TOOL_DEFS, VERSION } from "./gate.js";
import type { GateDeps, ToolResult } from "./types.js";

export async function handleCallTool(
  name: string,
  args: unknown,
  deps: GateDeps = {},
): Promise<ToolResult> {
  if (!isKnownTool(name)) {
    throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
  }
  if (
    args !== undefined &&
    (typeof args !== "object" || args === null || Array.isArray(args))
  ) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Arguments for tool ${name} must be a JSON object`,
    );
  }
  return callTool(name, (args ?? {}) as Record<string, unknown>, deps);
}

/** Build the stdio MCP server (transport not yet connected). */
export function createServer(deps: GateDeps = {}): Server {
  const server = new Server(
    { name: "storygate", version: VERSION },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOL_DEFS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const result = await handleCallTool(name, args, deps);
    return result as never;
  });

  return server;
}

/** Connect the MCP server over stdio. */
export async function startMcpServer(deps: GateDeps = {}): Promise<void> {
  await createServer(deps).connect(new StdioServerTransport());
}
