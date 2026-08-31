/** write-scope path helpers and completion verification. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { SessionId } from '@deepseek-ai/dsh-session'
import JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SubagentService from '@deepseek-ai/dsh-subagent'
import * as SubagentFork from '@deepseek-ai/dsh-subagent-fork-in-process'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import { MockAdapter } from '../../../core/agent-loop/tests/mock-adapter.ts'
import TeamService, { pathMatchesWriteScope, scopesOverlap, workspaceRelativePath } from '../src/index.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('write-scope-paths', () => {
  it('normalizes workspace-relative paths and detects overlap', () => {
    const cwd = '/tmp/project'
    expect(workspaceRelativePath(cwd, './docs/a.md')).toBe('docs/a.md')
    expect(workspaceRelativePath(cwd, '/tmp/project/docs/a.md')).toBe('docs/a.md')
    expect(workspaceRelativePath(cwd, '../outside')).toBeUndefined()
    expect(workspaceRelativePath(cwd, 'tmp/project/docs/a.md')).toBe('docs/a.md')
    expect(scopesOverlap('docs/notes-interface.md', 'docs')).toBe(true)
    expect(pathMatchesWriteScope('src/app.ts', 'src')).toBe(true)
    expect(pathMatchesWriteScope('src/app.ts', 'docs')).toBe(false)
  })

  it('rejects complete when a file scope resolves to a directory', async () => {
    const workdir = mkdtempSync(join(tmpdir(), 'dsh-team-verify-dir-'))
    roots.push(workdir)
    mkdirSync(join(workdir, 'index.html'), { recursive: true })
    const ctx = new Context()
    await mountAgentLoopTestDependencies(ctx)
    const storageRoot = mkdtempSync(join(tmpdir(), 'dsh-team-store-dir-'))
    roots.push(storageRoot)
    await ctx.plugin(JsonlSessionPersistence, { root: storageRoot })
    await ctx.plugin(AgentLoop, { agents: [] })
    await ctx.plugin(SubagentService)
    await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
    await ctx.plugin(SubagentFork, { providerName: 'fork' })
    await ctx.plugin(TeamService)
    ctx.llm.registerAdapter(['mock'], new MockAdapter(['hang']))
    const lead = ctx.agentLoop.create(SessionId('lead-verify-dir'), { provider: 'mock', model: 'mock' }, { cwd: workdir })
    const spawned = await ctx.agentTeams.spawnTeammate(lead, {
      name: 'coder',
      description: 'implementation',
      prompt: [{ type: 'text', text: 'wait' }],
      context: 'fresh',
      provider: 'spawn',
      signal: new AbortController().signal,
    })
    const coder = await vi.waitFor(() => {
      const child = ctx.agents.get(spawned.member.id)
      expect(child?.status).toBe('running')
      return child!
    }, { timeout: 5_000 })

    const task = await ctx.agentTeams.createTask(lead, {
      subject: 'html',
      description: 'write html',
      writeScopes: ['index.html'],
    })
    const assigned = await ctx.agentTeams.updateTask(lead, {
      taskId: task.id,
      expectedRevision: task.revision,
      action: 'reassign',
      owner: 'coder',
    })
    await expect(ctx.agentTeams.updateTask(coder, {
      taskId: task.id,
      expectedRevision: assigned.revision,
      action: 'complete',
    })).rejects.toMatchObject({ code: 'TEAM_TASK_VERIFICATION_FAILED' })

    ctx.agentTeams.interrupt(lead, 'coder')
    await vi.waitFor(() => { expect(ctx.agents.get(coder.id)).toBeUndefined() }, { timeout: 5_000 })
  })

  it('rejects complete when write scopes are missing on disk', async () => {
    const workdir = mkdtempSync(join(tmpdir(), 'dsh-team-verify-'))
    roots.push(workdir)
    const ctx = new Context()
    await mountAgentLoopTestDependencies(ctx)
    const storageRoot = mkdtempSync(join(tmpdir(), 'dsh-team-store-'))
    roots.push(storageRoot)
    await ctx.plugin(JsonlSessionPersistence, { root: storageRoot })
    await ctx.plugin(AgentLoop, { agents: [] })
    await ctx.plugin(SubagentService)
    await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
    await ctx.plugin(SubagentFork, { providerName: 'fork' })
    await ctx.plugin(TeamService)
    ctx.llm.registerAdapter(['mock'], new MockAdapter(['hang']))
    const lead = ctx.agentLoop.create(SessionId('lead-verify'), { provider: 'mock', model: 'mock' }, { cwd: workdir })

    const spawned = await ctx.agentTeams.spawnTeammate(lead, {
      name: 'coder',
      description: 'implementation',
      prompt: [{ type: 'text', text: 'wait' }],
      context: 'fresh',
      provider: 'spawn',
      signal: new AbortController().signal,
    })
    const coder = await vi.waitFor(() => {
      const child = ctx.agents.get(spawned.member.id)
      expect(child?.status).toBe('running')
      return child!
    }, { timeout: 5_000 })

    const task = await ctx.agentTeams.createTask(lead, {
      subject: 'docs',
      description: 'write docs',
      writeScopes: ['docs/notes-interface.md'],
    })
    const assigned = await ctx.agentTeams.updateTask(lead, {
      taskId: task.id,
      expectedRevision: task.revision,
      action: 'reassign',
      owner: 'coder',
    })
    await expect(ctx.agentTeams.updateTask(coder, {
      taskId: task.id,
      expectedRevision: assigned.revision,
      action: 'complete',
    })).rejects.toMatchObject({ code: 'TEAM_TASK_VERIFICATION_FAILED' })

    mkdirSync(join(workdir, 'docs'), { recursive: true })
    writeFileSync(join(workdir, 'docs/notes-interface.md'), '# notes')
    await expect(ctx.agentTeams.updateTask(coder, {
      taskId: task.id,
      expectedRevision: assigned.revision,
      action: 'complete',
    })).resolves.toMatchObject({ status: 'completed' })

    ctx.agentTeams.interrupt(lead, 'coder')
    await vi.waitFor(() => { expect(ctx.agents.get(coder.id)).toBeUndefined() }, { timeout: 5_000 })
  })
})
