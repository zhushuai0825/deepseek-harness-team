---
name: team-peer-coordination
description: Use when Agent Teams has two or more teammates whose work touches shared files, APIs, DOM selectors, schemas, or task ordering — especially designer/coder or spec/implement pairs. Load before spawn_teammate, team_task_create, or cross-role integration work.
---

# Team peer coordination

Agent Teams shares one working directory. Teammates can message each other, but **blocking alignment must use `followup_task`**, not quiet `send_message`.

## When to load

Load this skill when:

- You are the Lead and about to spawn **two or more** teammates with overlapping surfaces (HTML/CSS + JS, API + client, schema + implementation).
- You are a teammate about to depend on another member's output.
- The user asked for mutual confirmation, interface freeze, or "designer and coder must agree before coding".

Skip it for a single-teammate delegation or purely disjoint work (research vs docs in separate trees).

## Tool choice

| Need | Tool |
|------|------|
| Progress note, no reply required | `send_message` (quiet) |
| Question, approval, interface change, blocker | **`followup_task`** (wakes target) |
| Wait for task/mail/roster change after someone is already active | `wait_agent` |
| Wake an inactive required peer before waiting | **`followup_task` first**, then `wait_agent` |

Never treat `send_message` as approval. If work must not continue until the peer answers, use `followup_task`.

## Single source of truth

Before parallel implementation, the Lead (or the owning teammate) creates one interface artifact, for example:

- `docs/team-interface.md`, or
- `docs/<feature>-interface.md`

It must name at least:

- file paths each role owns or reads
- public selectors / ids / endpoints / types / event names
- version or "frozen at" note after confirmation

Record the path in the task board (`writeScopes` + description). Treat that file as the contract until a followup-approved revision replaces it.

## Designer / coder pattern

Use this task chain on the board (Lead creates; names are examples):

1. **designer | Interface draft** — produce `docs/team-interface.md` + static structure; no dependency.
2. **coder | Confirm interface** — depends on (1). **Do not claim until** coder has sent `followup_task` to designer and received explicit confirmation (or a revised doc + confirmation).
3. **designer | Visual polish** — depends on (1); may run parallel to (2) if it does not change selectors the coder must confirm.
4. **coder | Implement logic** — depends on (2). Implement only against the confirmed interface file.
5. **Lead | Integrate and verify** — depends on completed implementation tasks; run smoke test, summarize for the user.

### Coder rules

- Before the first line of implementation code, `followup_task` designer with concrete questions tied to `docs/team-interface.md`.
- If DOM/selectors/events do not match the file, stop and `followup_task` designer; do not guess.
- If you must change a shared contract, propose the change via `followup_task` and wait for confirmation before editing the interface file or dependent code.

### Designer rules

- Publish the interface file before coder confirmation is requested.
- If you change anything that affects selectors, events, or shared paths, `followup_task` coder **before** continuing dependent work.
- Answer coder `followup_task` prompts with explicit approve/revise instructions, not vague encouragement.

## General multi-role pattern

For any pair of roles (backend/frontend, spec/implement, test/build):

1. Lead spawns teammates with **descriptions that embed**: interface file path, who owns writes, and "blocking questions use followup_task".
2. Create tasks with **DAG dependencies** so downstream work cannot be claimed before upstream confirmation tasks complete.
3. Put "confirmation received" in the completion criteria of the gate task, not just "file exists".
4. Use `writeScopes` on tasks to mark expected directories; treat overlap warnings as signals to coordinate, not as locks.

## Lead checklist

Before the final user answer:

- [ ] Required gate tasks (interface confirm, integration) are **completed** on the board.
- [ ] Completed tasks were verified with read/glob — files exist, not just claimed.
- [ ] Lead did **not** silently rewrite files inside teammate writeScopes unless the user asked for a takeover.
- [ ] No open blocking `followup_task` threads you started still unanswered.
- [ ] `wait_agent` used after required peers were woken, not instead of waking inactive peers.
- [ ] Final diff matches the last confirmed interface artifact.
- [ ] Teammate file tools used workspace-relative paths (no absolute `/Users/...` write targets).
- [ ] Lead stopped after the final integration report; no extra turns without new user input.

## File paths

All teammates share one cwd. In write/edit/glob/read, use paths relative to the workspace root (`docs/foo.md`, `index.html`). Do not write to absolute paths or reconstructed `Users/.../project/...` prefixes.

## Anti-patterns

- Coder implements while interface is still draft and no followup confirmation happened.
- Quiet `send_message` used for "can I proceed?" when the sender continues anyway.
- Both roles edit the same interface file without a followup thread.
- Lead answers the user while a required teammate task is still `in_progress` or unconfirmed.
- Lead backfills designer/coder files after spawn and still reports "full team collaboration".
- Teammate retries `danger-full-access` escalation in a loop instead of reporting the denial to Lead.
