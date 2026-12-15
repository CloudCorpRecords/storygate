# storygate

Local spec gate: serves a story bundle and runs its build/test/command checks on this machine.

> **Disclosure — this server runs local commands.** storygate's
> `check_story` tool evaluates a story's criteria, and criteria of
> kind `build`, `tests`, and `command` are checked by **executing
> the command string the bundle itself supplies, through a shell,
> on this machine** — the same evaluation engine CI runs. The
> commands come only from your own local bundle files
> (`.linebreak/spec/bundle.json`, or the directory named by
> `STORYGATE_SPEC_DIR`); no command string can arrive from a
> network peer, and the server opens no network connections.
> Do not point storygate at a bundle you do not trust.

storygate is a rebuild of the linebreak-gate MCP bridge
(`com.linebreakapp/linebreak-gate`). It serves the approved
acceptance-criteria bundle under `.linebreak/spec/` over stdio.
Git is the transport — no network, no account.

## The tools

- **`list_stories`** — List the stories in the approved acceptance-criteria bundle (.linebreak/spec/), with their criteria counts and local state.
- **`get_story`** — Read one story's criteria as agent context, before code is written. Required: `story_id`.
- **`next_story`** — Return the next story to work on from the approved bundle, following the bundle order and local state.
- **`set_story_status`** — Record a story's local working status (e.g. started). Local state only: this never edits or invalidates an approved criterion. Required: `story_id`, `status`.
- **`check_story`** — Evaluate one story's criteria with the same evaluation engine CI runs, scoped to that story. Required: `story_id`. **Runs local commands from the bundle** (see the disclosure above).
- **`spec_status`** — Report the bundle's approval and offline signature state.

## The bundle

The bundle directory is `.linebreak/spec/` under the working
directory (override: `STORYGATE_SPEC_DIR`). It holds one file:

```json
{
  "approved_by": "rene",
  "approved_at": "2026-12-15T00:00:00Z",
  "signature": "…or null…",
  "stories": [
    {
      "id": "s1",
      "title": "First story",
      "criteria": [
        {"id": "c-build", "kind": "build", "text": "It builds", "command": "npm run build"},
        {"id": "c-manual", "kind": "manual", "text": "Reviewed by a human"}
      ]
    }
  ]
}
```

Criterion kinds: `build`, `tests`, `command` (machine criteria —
checked by running their `command` string; exit 0 passes, any
other exit code fails; a machine criterion with no `command` is
an honest `error`, never a pass) and `manual` (satisfied iff a
sign-off file exists at `.linebreak/spec/signoffs/<criterion_id>.json`,
a JSON object `{approver, note}`).

**The bundle is read-only to storygate.** No tool ever writes,
edits, or invalidates the bundle file or an approved criterion.
Local working state lives in a separate file the server owns,
`.linebreak/spec/.storygate-state.json` (`{statuses: {story_id: string}}`),
written only by `set_story_status`.

With no bundle present, `list_stories` returns an empty list
with `bundle_present: false`, `spec_status` reports
`{bundle_present: false}`, and `get_story` / `next_story` /
`check_story` / `set_story_status` return honest errors — no
stories are ever fabricated.

`next_story` returns the first story in bundle order with no
local status recorded, or whose status is not `done` (the status
vocabulary is the caller's; `set_story_status` records free-form
strings).

## Install and run

As an MCP server via npm:

```bash
npx -y @reneturcios/storygate mcp
```

MCP client configuration:

```json
{
  "mcpServers": {
    "storygate": {
      "command": "npx",
      "args": ["-y", "@reneturcios/storygate", "mcp"]
    }
  }
}
```

As a container:

```bash
docker run -i ghcr.io/cloudcorprecords/storygate
docker run --rm ghcr.io/cloudcorprecords/storygate list_stories '{}'
```

## CLI

One binary serves both the command line and the MCP server. Each
tool is a subcommand taking a single JSON string with that tool's
arguments:

```bash
storygate list_stories '{}'
storygate get_story '{"story_id":"s1"}'
storygate check_story '{"story_id":"s1"}'
storygate --version
```

Exit codes: `0` when the call succeeds, `1` when the result is an
error, and `2` for usage problems such as an unknown subcommand
or a malformed JSON argument.

## Configuration

- `STORYGATE_SPEC_DIR` — Overrides the bundle directory. The
  default is `.linebreak/spec/` under the working directory.
  (The override variable is a reconstruction added by this
  rebuild, for tests.)

## Development

```bash
npm install
npm run build   # tsc -> dist/ (dist/cli.js is the bin)
npm test        # tsx --test test/*.test.ts — temp bundles, fake executor, no network
npm run dev     # run the CLI from source
```

The test suite checks the served tool list against the captured
fixture, asserts the bundle file's bytes are unchanged after
every tool call, proves a manual criterion is satisfied iff its
sign-off file exists, proves command criteria execute via a
shell and pass/fail on exit code, proves `set_story_status`
writes only the state file, and proves a missing bundle yields
honest errors rather than fabricated stories.

## License

MIT — see `LICENSE`. Copyright (c) 2026 Rene Turcios.
