/** Lead pre-execute guard against teammate writeScopes. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { CallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SubagentService from '@deepseek-ai/dsh-subagent'
import * as SubagentFork from '@deepseek-ai/dsh-subagent-fork-in-process'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tools'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import TeamService from '../../agent-team/src/index.ts'
import * as toolTeam from '../src/index.ts'

const SIGNAL = new AbortController().signal
const roots: string[] = []
let callNumber = 0

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

async function setupWithWorkspace() {
  const workdir = mkdtempSync(join(tmpdir(), 'dsh-lead-guard-'))
  roots.push(workdir)
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  const storageRoot = mkdtempSync(join(tmpdir(), 'dsh-lead-guard-store-'))
  roots.push(storageRoot)
  await ctx.plugin(JsonlSessionPersistence, { root: storageRoot })
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(SubagentService)
  await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
  await ctx.plugin(SubagentFork, { providerName: 'fork' })
  await ctx.plugin(TeamService)
  const fiber = await ctx.plugin(toolTeam)
  ctx.llm.registerAdapter(['mock'], new MockAdapter([textResponse('ready')]))
  const lead = ctx.agentLoop.create(SessionId('lead-guard'), { provider: 'mock', model: 'mock' }, { cwd: workdir })
  lead.ctx.tools.register(defineContentToolFixture({
    name: 'write',
    description: 'test write',
    parameters: {
      file_path: { type: 'string', required: true },
      contents: { type: 'string', required: true },
    },
    async execute() {
      return [{ type: 'text', text: 'ok' }]
    },
  }))
  return { ctx, lead, fiber, workdir }
}

function execute(ctx: Context, agent: Agent, name: string, args: Record<string, unknown>) {
  return ctx.tools.execute({
    callId: CallId(`guard-call-${++callNumber}`),
    name,
    arguments: args,
    signal: SIGNAL,
    agent,
  })
}

function text(result: Awaited<ReturnType<typeof execute>>): string {
  return result.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
}

describe('installLeadWriteGuard', () => {
  it('denies Lead writes inside an active teammate writeScope', async () => {
    const { ctx, lead } = await setupWithWorkspace()
    await ctx.agentTeams.spawnTeammate(lead, {
      name: 'designer',
      description: 'design',
      prompt: [{ type: 'text', text: 'wait' }],
      context: 'fresh',
      provider: 'spawn',
      signal: SIGNAL,
    })
    await vi.waitFor(() => {
      expect(ctx.agentTeams.listMembers(lead).some(member => member.name === 'designer')).toBe(true)
    }, { timeout: 5_000 })

    const task = await ctx.agentTeams.createTask(lead, {
      subject: 'interface',
      description: 'draft docs',
      writeScopes: ['docs'],
    })
    const assigned = await ctx.agentTeams.updateTask(lead, {
      taskId: task.id,
      expectedRevision: task.revision,
      action: 'reassign',
      owner: 'designer',
    })
    expect(assigned.ownerName).toBe('designer')

    const denied = await execute(ctx, lead, 'write', {
      file_path: 'docs/notes-interface.md',
      contents: '# notes',
    })
    expect(denied.isError).toBe(true)
    expect(text(denied)).toContain('Team policy')
    expect(text(denied)).toContain('designer')

    const allowed = await execute(ctx, lead, 'write', {
      file_path: 'README.md',
      contents: '# ok',
    })
    expect(allowed.isError).toBe(false)
  })
})
