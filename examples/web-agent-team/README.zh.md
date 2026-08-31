# Web Agent Teams Host Overlay

[English](README.md) | 中文

把实验性 Agent Teams 的 **host** 服务挂进 `dsh web`，且不改动交付的 base / web-app bundle：

```sh
pnpm dsh web --patch examples/web-agent-team/cordis.yml
```

然后在 UI 里选择 **团队模式**（`team`）agent preset。该 preset 已挂载 `@deepseek-ai/dsh-experimental-tool-agent-team`（模型工具）；本 overlay 提供对应的 `ctx.agentTeams` host 服务。

## 做什么 / 不做什么

| 层 | 来源 |
|----|------|
| `ctx.agentTeams`（花名册、邮箱、任务板） | 本 patch |
| `spawn_teammate` 等 Team 工具 | `team` agent preset |
| 不加 `--patch` 的默认 `dsh web` | 无 host Team 服务 |

若没有本 patch（或等价的 profile `cordis.patch.yml`），团队模式可能只显示徽章，工具目录里却没有 `spawn_teammate`。

## 写入 profile 持久化

把与本文件相同的 `id: agent-team` / `@deepseek-ai/dsh-experimental-agent-team` 行合并进：

`$DSH_HOME/profiles/web/cordis.patch.yml`

## 参见

- 晋升清单（合同冻结前勿移出 experimental）：[`PROMOTION.md`](./PROMOTION.md)
- Headless：`examples/headless-agent/team.cordis.snapshot.yml`
- Preset：`apps/cli/config/agent-presets/team/`
- 文档：`docs/subsystems/agent-team.md`
