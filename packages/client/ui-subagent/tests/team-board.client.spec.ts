/** foldTeamBoard: Lead Session team/member + team/task → read-only Web board. */
import { describe, expect, it } from 'vitest'
import { foldTeamBoard, teamBoardVisible } from '../src/client/team-board-model.ts'
import { createHostTeamProbe } from '../src/client/team-health.ts'

describe('foldTeamBoard', () => {
  it('folds roster and tasks, dropping deleted rows', () => {
    const state = foldTeamBoard([
      {
        type: 'team/member',
        data: {
          member: {
            id: 'm1', name: 'designer', description: 'UI', phase: 'active',
          },
        },
      },
      {
        type: 'team/task',
        data: {
          task: {
            id: 't1',
            revision: 1,
            subject: 'Draft',
            description: 'interface',
            status: 'in_progress',
            ownerId: 'm1',
            blockedBy: [],
            writeScopes: ['docs'],
          },
        },
      },
      {
        type: 'team/task',
        data: {
          task: {
            id: 't2',
            revision: 2,
            subject: 'Gone',
            description: 'deleted',
            status: 'deleted',
            blockedBy: [],
            writeScopes: [],
          },
        },
      },
      { type: 'user/message', data: {} },
    ])
    expect(state.members).toEqual([{
      id: 'm1', name: 'designer', description: 'UI', phase: 'active',
    }])
    expect(state.tasks).toEqual([{
      id: 't1',
      revision: 1,
      subject: 'Draft',
      description: 'interface',
      status: 'in_progress',
      ownerId: 'm1',
      blockedBy: [],
      writeScopes: ['docs'],
    }])
    expect(teamBoardVisible(state)).toBe(true)
  })

  it('keeps the latest revision for the same task id', () => {
    const state = foldTeamBoard([
      {
        type: 'team/task',
        data: {
          task: {
            id: 't1', revision: 1, subject: 'A', description: 'a',
            status: 'pending', blockedBy: [], writeScopes: [],
          },
        },
      },
      {
        type: 'team/task',
        data: {
          task: {
            id: 't1', revision: 2, subject: 'B', description: 'b',
            status: 'completed', blockedBy: [], writeScopes: ['src'],
          },
        },
      },
    ])
    expect(state.tasks[0]).toMatchObject({
      subject: 'B', status: 'completed', writeScopes: ['src'],
    })
  })
})

describe('createHostTeamProbe', () => {
  it('returns undefined when inventory Remote is absent', async () => {
    const probe = createHostTeamProbe(() => undefined)
    await expect(probe()).resolves.toBeUndefined()
  })

  it('detects an enabled experimental-agent-team entry', async () => {
    const probe = createHostTeamProbe(() => ({
      pluginInventory: {
        list: async () => ({
          ok: true as const,
          value: {
            entries: [{
              entryId: 'agent-team',
              moduleName: '@deepseek-ai/dsh-experimental-agent-team',
              enabled: true,
              fiberPhase: 'active',
            }],
          },
        }),
      },
    }))
    await expect(probe()).resolves.toBe(true)
  })

  it('returns false when the Team host package is missing', async () => {
    const probe = createHostTeamProbe(() => ({
      pluginInventory: {
        list: async () => ({
          ok: true as const,
          value: {
            entries: [{
              entryId: 'other',
              moduleName: '@deepseek-ai/dsh-other',
              enabled: true,
              fiberPhase: 'active',
            }],
          },
        }),
      },
    }))
    await expect(probe()).resolves.toBe(false)
  })
})
