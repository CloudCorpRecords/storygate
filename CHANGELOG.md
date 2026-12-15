# Changelog

## 0.1.0 (2026-12-15)

- First release: a local rebuild of the linebreak-gate MCP bridge (com.linebreakapp/linebreak-gate v1.10.2). Six tools over the approved acceptance-criteria bundle at `.linebreak/spec/` (override `STORYGATE_SPEC_DIR`): `list_stories`, `get_story`, `next_story`, `set_story_status`, `check_story`, `spec_status`.
- `check_story` evaluates criteria with the same evaluation engine CI runs: `build`/`tests`/`command` criteria execute the bundle-supplied command strings on this machine (disclosed in the server and tool descriptions and the README); `manual` criteria are satisfied iff a sign-off file exists at `signoffs/<criterion_id>.json`.
- The approved bundle is never written by any tool; local state lives only in the separate `.storygate-state.json` file, written only by `set_story_status`.
- One bin serves the CLI (one subcommand per tool, plus `--version`) and the stdio MCP server (`mcp` subcommand). No network, no account.
