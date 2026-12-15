# BUILD-REPORT — storygate

Rebuild of `com.linebreakapp/linebreak-gate` v1.10.2 (PyPI
`linebreak-gate`) as a local MCP server, per
`specs-batch28/storygate.md`. Built 2026-12-15. Not published.

## Surface

6 tools, fixture-governed (`harness/fixtures/linebreak-gate-tools-original.json`):
`list_stories`, `get_story`, `next_story`, `set_story_status`,
`check_story`, `spec_status`. Parity: PASS 100.0, 6/6 tools
identical (see `parity-out/`).

## Behaviour (spec reconstructions, as labelled in the spec)

- Bundle: `.linebreak/spec/bundle.json` under the working
  directory; override env `STORYGATE_SPEC_DIR` (reconstruction,
  for tests). Format per the spec's labelled reconstruction.
- PINNED INVARIANT held: no tool writes the bundle file. Local
  state lives only in `.storygate-state.json`, written only by
  `set_story_status`. Tests hash the bundle before/after calls.
- `check_story`: build/tests/command criteria execute the
  bundle-supplied command string through an injectable executor
  (default: `/bin/sh` via `node:child_process` exec); exit 0 =
  satisfied, non-zero = failed, no command = honest `error`.
  Manual criteria are satisfied iff
  `signoffs/<criterion_id>.json` exists.
- `next_story` selection rule (reconstruction, per spec): first
  story in bundle order with no recorded status or a status
  other than `done`.
- No bundle: `list_stories` returns an empty list with
  `bundle_present: false`; `spec_status` returns
  `{bundle_present: false}`; the other tools return honest
  errors. Nothing is fabricated.

## GATE-POLICY class 11 disclosure

Class 11 (local task-runner) condition (b): the fixture's
`check_story` description does not itself disclose command
execution, and the fixture governs tools/list parity, so the
fixture-served description was NOT altered. The disclosure is
carried by:

- `server.json` description (94 chars): "Local spec gate:
  serves a story bundle and runs its build/test/command checks
  on this machine."
- `package.json` description and the README's prominent
  disclosure block at the top, plus the `check_story` entry in
  the README tool list.

## Verification

- `npm run build` clean; `npm test`: 9 tests, 9 pass, 0 fail.
- Lockfile: 128 package entries (calcscript dependency set).
- Tree: exactly 20 factory files (excluding dist/, node_modules/,
  parity-out/).
