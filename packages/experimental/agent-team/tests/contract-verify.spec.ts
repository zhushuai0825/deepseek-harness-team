/** contract-verify: parse interface docs and verify implementation scopes. */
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
import TeamService, { TeamTaskId } from '../src/index.ts'
import {
  assertContractInScopes,
  extractContractRequirements,
  resolveContractDocPath,
} from '../src/contract-verify.ts'
import type { TeamFoldState } from '../src/fold.ts'

const SAMPLE_CONTRACT = `# Interface

| 元素 | ID | Class |
|------|-----|-------|
| 主容器 | \`#notes-board\` | \`.notes-board\` |
| 添加按钮 | \`#add-note-btn\` | \`.notes-board__add-btn\` |

#### \`addNote\`

#### \`deleteNote\`

\`note:added\`

## 4. localStorage 存储约定

notes_board_data
`

const NUMBERED_API_CONTRACT = `# 便签板接口契约

| 选择器 | 说明 |
|--------|------|
| \`#notes-board\` | 容器 |
| \`#add-note-btn\` | 按钮 |
| \`.note-card\` | 卡片 |

## 2. API 契约

### 2.1 \`addNote(text)\`

### 2.2 \`deleteNote(id)\`

### 2.3 \`editNote(id, newText)\`

### 2.4 \`getNotes()\`

\`note:added\` \`note:deleted\` \`note:edited\`

## 4. 持久化

### 4.1 存储 Key

\`notes_board_data\`
`

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('extractContractRequirements', () => {
  it('extracts ids, classes, apis, events, and storage keys', () => {
    const requirements = extractContractRequirements(SAMPLE_CONTRACT)
    expect(requirements.ids).toEqual(expect.arrayContaining(['notes-board', 'add-note-btn']))
    expect(requirements.classes).toEqual(expect.arrayContaining(['notes-board', 'notes-board__add-btn']))
    expect(requirements.apis).toEqual(expect.arrayContaining(['addNote', 'deleteNote']))
    expect(requirements.events).toContain('note:added')
    expect(requirements.storageKeys).toContain('notes_board_data')
  })

  it('extracts apis from numbered ### 2.x headings and 持久化 sections', () => {
    const requirements = extractContractRequirements(NUMBERED_API_CONTRACT)
    expect(requirements.apis).toEqual(expect.arrayContaining([
      'addNote', 'deleteNote', 'editNote', 'getNotes',
    ]))
    expect(requirements.events).toEqual(expect.arrayContaining(['note:added', 'note:deleted', 'note:edited']))
    expect(requirements.storageKeys).toContain('notes_board_data')
  })
})

describe('assertContractInScopes', () => {
  it('passes when implementation files contain contract markers', async () => {
    const workdir = mkdtempSync(join(tmpdir(), 'dsh-contract-pass-'))
    roots.push(workdir)
    mkdirSync(join(workdir, 'docs'), { recursive: true })
    writeFileSync(join(workdir, 'docs/notes-interface.md'), SAMPLE_CONTRACT)
    writeFileSync(join(workdir, 'index.html'), '<div id="notes-board" class="notes-board"><button id="add-note-btn" class="notes-board__add-btn"></button></div>')
    writeFileSync(join(workdir, 'script.js'), `
      function addNote() { document.dispatchEvent(new CustomEvent('note:added')); }
      function deleteNote() {}
      localStorage.setItem('notes_board_data', '{}');
    `)

    await expect(assertContractInScopes(workdir, 'docs/notes-interface.md', ['index.html', 'script.js']))
      .resolves.toBeUndefined()
  })

  it('rejects when required contract markers are missing', async () => {
    const workdir = mkdtempSync(join(tmpdir(), 'dsh-contract-fail-'))
    roots.push(workdir)
    mkdirSync(join(workdir, 'docs'), { recursive: true })
    writeFileSync(join(workdir, 'docs/notes-interface.md'), SAMPLE_CONTRACT)
    writeFileSync(join(workdir, 'index.html'), '<div id="wrong-id"></div>')
    writeFileSync(join(workdir, 'script.js'), 'console.log("empty");')

    await expect(assertContractInScopes(workdir, 'docs/notes-interface.md', ['index.html', 'script.js']))
      .rejects.toThrow(/does not match contract/)
  })

  it('rejects numbered-api contracts when editNote is missing from implementation', async () => {
    const workdir = mkdtempSync(join(tmpdir(), 'dsh-contract-numbered-fail-'))
    roots.push(workdir)
    mkdirSync(join(workdir, 'docs'), { recursive: true })
    writeFileSync(join(workdir, 'docs/notes-interface.md'), NUMBERED_API_CONTRACT)
    writeFileSync(join(workdir, 'index.html'), '<div id="notes-board"><button id="add-note-btn"></button><div class="note-card"></div></div>')
    writeFileSync(join(workdir, 'script.js'), `
      function addNote() {}
      function deleteNote() {}
      function getNotes() {}
      window.NotesBoard = { addNote, deleteNote, getNotes };
      localStorage.setItem('notes_board_data', '[]');
      document.dispatchEvent(new CustomEvent('note:added'));
    `)

    await expect(assertContractInScopes(workdir, 'docs/notes-interface.md', ['index.html', 'script.js']))
      .rejects.toThrow(/apis:editNote/)
  })
})

describe('resolveContractDocPath', () => {
  it('prefers completed blocker write scopes over docs fallback', async () => {
    const workdir = mkdtempSync(join(tmpdir(), 'dsh-contract-resolve-'))
    roots.push(workdir)
    mkdirSync(join(workdir, 'docs'), { recursive: true })
    writeFileSync(join(workdir, 'docs/notes-interface.md'), '# fallback')
    writeFileSync(join(workdir, 'docs/custom-interface.md'), '# blocker')

    const state = {
      tasks: new Map([
        [TeamTaskId('task-1'), {
          id: TeamTaskId('task-1'),
          revision: 2,
          subject: 'docs',
          description: 'docs',
          status: 'completed',
          blockedBy: [],
          writeScopes: ['docs/custom-interface.md'],
        }],
        [TeamTaskId('task-2'), {
          id: TeamTaskId('task-2'),
          revision: 1,
          subject: 'code',
          description: 'code',
          status: 'in_progress',
          blockedBy: [TeamTaskId('task-1')],
          writeScopes: ['index.html'],
        }],
      ]),
    } as unknown as TeamFoldState

    await expect(resolveContractDocPath(workdir, state, state.tasks.get(TeamTaskId('task-2'))!))
      .resolves.toBe('docs/custom-interface.md')
  })
})

describe('task complete contract verification', () => {
  it('rejects complete when implementation deviates from blocker contract', async () => {
    const workdir = mkdtempSync(join(tmpdir(), 'dsh-contract-complete-'))
    roots.push(workdir)
    mkdirSync(join(workdir, 'docs'), { recursive: true })
    writeFileSync(join(workdir, 'docs/notes-interface.md'), SAMPLE_CONTRACT)
    writeFileSync(join(workdir, 'index.html'), '<div id="notes-board"></div>')
    writeFileSync(join(workdir, 'script.js'), 'function addNote() {}')

    const ctx = new Context()
    await mountAgentLoopTestDependencies(ctx)
    const storageRoot = mkdtempSync(join(tmpdir(), 'dsh-contract-store-'))
    roots.push(storageRoot)
    await ctx.plugin(JsonlSessionPersistence, { root: storageRoot })
    await ctx.plugin(AgentLoop, { agents: [] })
    await ctx.plugin(SubagentService)
    await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
    await ctx.plugin(SubagentFork, { providerName: 'fork' })
    await ctx.plugin(TeamService)
    ctx.llm.registerAdapter(['mock'], new MockAdapter(['hang']))
    const lead = ctx.agentLoop.create(SessionId('lead-contract'), { provider: 'mock', model: 'mock' }, { cwd: workdir })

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

    const docsTask = await ctx.agentTeams.createTask(lead, {
      subject: 'contract',
      description: 'write contract',
      writeScopes: ['docs/notes-interface.md'],
    })
    const docsAssigned = await ctx.agentTeams.updateTask(lead, {
      taskId: docsTask.id,
      expectedRevision: docsTask.revision,
      action: 'reassign',
      owner: 'coder',
    })
    await ctx.agentTeams.updateTask(coder, {
      taskId: docsTask.id,
      expectedRevision: docsAssigned.revision,
      action: 'complete',
    })

    const implTask = await ctx.agentTeams.createTask(lead, {
      subject: 'impl',
      description: 'implement',
      blockedBy: [docsTask.id],
      writeScopes: ['index.html', 'script.js'],
    })
    const implAssigned = await ctx.agentTeams.updateTask(lead, {
      taskId: implTask.id,
      expectedRevision: implTask.revision,
      action: 'reassign',
      owner: 'coder',
    })
    await expect(ctx.agentTeams.updateTask(coder, {
      taskId: implTask.id,
      expectedRevision: implAssigned.revision,
      action: 'complete',
    })).rejects.toMatchObject({ code: 'TEAM_TASK_CONTRACT_VIOLATION' })

    writeFileSync(join(workdir, 'script.js'), `
      function addNote() { document.dispatchEvent(new CustomEvent('note:added')); }
      function deleteNote() {}
      localStorage.setItem('notes_board_data', '{}');
    `)
    writeFileSync(join(workdir, 'index.html'), '<div id="notes-board" class="notes-board"><button id="add-note-btn" class="notes-board__add-btn"></button></div>')
    await expect(ctx.agentTeams.updateTask(coder, {
      taskId: implTask.id,
      expectedRevision: implAssigned.revision,
      action: 'complete',
    })).resolves.toMatchObject({ status: 'completed' })

    ctx.agentTeams.interrupt(lead, 'coder')
    await vi.waitFor(() => { expect(ctx.agents.get(coder.id)).toBeUndefined() }, { timeout: 5_000 })
  })
})
