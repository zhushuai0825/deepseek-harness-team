# Agent Teams — leaving experimental

Checklist before promoting `@deepseek-ai/dsh-experimental-agent-team` and
`@deepseek-ai/dsh-experimental-tool-agent-team` out of `packages/experimental`
into a supported product surface. **Do not move packages until every gate below
is explicitly signed off.** Release bundles / `apps/cli` must not gain these
deps while they remain experimental.

## Contract freeze

- [ ] Public tool names + JSON schemas frozen (`spawn_teammate`, task/mail tools)
- [ ] Session event types `team/member`, `team/task`, `team/message` versioned
- [ ] Host service `ctx.agentTeams` surface documented; breaking changes need migration
- [ ] CAS task revision + writeScopes semantics documented as advisory (not FS locks)

## Reliability

- [ ] Cold standing mount of `team` preset always installs tools (no silent Lead-only)
- [ ] Host mount required: `examples/web-agent-team` or profile `cordis.patch.yml`
- [ ] Web health banner reports missing host / empty roster after a turn
- [ ] HMR / dispose / interrupt races covered by package tests

## Product surface

- [ ] Read-only roster + task board in Web (human observation)
- [ ] Overall timeline: catalog-driven refresh (push-like); optional Team Remote later
- [ ] Per-member FS permission model decided (today: shared cwd + Team peers inherit Lead sandbox/askable approval; ordinary subagents still pin approval never)
- [ ] Spawn compliance: policy + UI empty-team warning; optional hard gate later

## Release boundary

- [ ] Move packages out of `experimental/` only after contract freeze
- [ ] Add to release / web-app composition deliberately (not via accidental import)
- [ ] Headless + Web examples updated; docs under `docs/subsystems/agent-team.md`
- [ ] Deprecation plan for any renamed tools or event shapes

## Explicit non-goals until freeze

- Shipping Team host inside default `dsh web` without `--patch`
- Treating `writeScopes` as enforceable file ACLs
- Blocking user turns until `spawn_teammate` succeeds
