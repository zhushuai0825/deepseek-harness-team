# Web Agent Teams host overlay

English | [中文](README.zh.md)

Mounts the experimental Agent Teams **host** service into a `dsh web` process without changing the shipped base / web-app bundles:

```sh
pnpm dsh web --patch examples/web-agent-team/cordis.yml
```

Then select the **Team Mode** (`team`) agent preset in the UI. That preset already mounts `@deepseek-ai/dsh-experimental-tool-agent-team` (model tools). This overlay supplies the matching `ctx.agentTeams` host service.

## What this does / does not do

| Layer | Source |
|-------|--------|
| `ctx.agentTeams` (roster, mailbox, tasks) | this patch |
| `spawn_teammate` and other Team tools | `team` agent preset |
| Default `dsh web` without `--patch` | no host Team service |

Without this patch (or an equivalent profile `cordis.patch.yml`), Team Mode can show the badge while the tool catalog has no `spawn_teammate`.

## Persist for a profile

```sh
# merge into the web profile (already common for local lab machines):
# $DSH_HOME/profiles/web/cordis.patch.yml
```

Keep the same `id: agent-team` / `@deepseek-ai/dsh-experimental-agent-team` row as in this file.

## See also

- Promotion checklist (do not leave experimental until freeze): [`PROMOTION.md`](./PROMOTION.md)
- Headless Teams composition: `examples/headless-agent/team.cordis.snapshot.yml`
- Team preset: `apps/cli/config/agent-presets/team/`
- Subsystem docs: `docs/subsystems/agent-team.md`
