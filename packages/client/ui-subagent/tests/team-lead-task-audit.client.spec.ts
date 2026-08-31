/** foldLeadTaskViolations: Lead task-board claim/complete audit. */
import { describe, expect, it } from 'vitest'
import { foldLeadTaskViolations } from '../src/client/team-lead-task-audit.ts'

const LEAD_ID = 'lead-session'
const DESIGNER_ID = 'designer-session'

const scopedTask = {
  id: 'task-1',
  revision: 2,
  subject: 'Draft interface',
  description: 'docs contract',
  status: 'in_progress' as const,
  ownerId: DESIGNER_ID,
  blockedBy: [],
  writeScopes: ['docs'],
}

describe('foldLeadTaskViolations', () => {
  it('flags Lead claim attempts on scoped tasks from tool/call', () => {
    const violations = foldLeadTaskViolations([
      {
        type: 'tool/call',
        data: {
          callId: 'c1',
          name: 'team_task_update',
          arguments: JSON.stringify({
            task_id: 'task-1',
            expected_revision: 1,
            action: 'claim',
          }),
        },
      },
    ], [scopedTask], LEAD_ID)

    expect(violations).toEqual([{
      kind: 'claim',
      taskId: 'task-1',
      code: 'TEAM_LEAD_SCOPE_CLAIM_FORBIDDEN',
    }])
  })

  it('flags Lead complete attempts on teammate-owned tasks', () => {
    const violations = foldLeadTaskViolations([
      {
        type: 'tool/call',
        data: {
          callId: 'c2',
          name: 'team_task_update',
          arguments: JSON.stringify({
            task_id: 'task-1',
            expected_revision: 2,
            action: 'complete',
          }),
        },
      },
    ], [scopedTask], LEAD_ID)

    expect(violations).toEqual([{
      kind: 'complete',
      taskId: 'task-1',
      code: 'TEAM_LEAD_COMPLETE_FORBIDDEN',
    }])
  })

  it('flags blocked tool/result errors with Lead task codes', () => {
    const violations = foldLeadTaskViolations([
      {
        type: 'tool/call',
        data: {
          callId: 'c3',
          name: 'team_task_update',
          arguments: JSON.stringify({
            task_id: 'task-1',
            expected_revision: 2,
            action: 'complete',
          }),
        },
      },
      {
        type: 'tool/result',
        data: {
          message: {
            source: { callId: 'c3' },
            content: [{
              type: 'tool-result',
              isError: true,
              content: [{ type: 'text', text: 'TEAM_LEAD_COMPLETE_FORBIDDEN: blocked' }],
            }],
          },
        },
      },
    ], [scopedTask], LEAD_ID)

    expect(violations.length).toBeGreaterThanOrEqual(1)
    expect(violations.some(v => v.code === 'TEAM_LEAD_COMPLETE_FORBIDDEN')).toBe(true)
  })

  it('flags anomalous scoped Lead ownership from team/task events', () => {
    const violations = foldLeadTaskViolations([
      {
        type: 'team/task',
        data: {
          task: {
            id: 'task-1',
            revision: 3,
            subject: 'docs',
            description: 'docs',
            status: 'in_progress',
            ownerId: LEAD_ID,
            blockedBy: [],
            writeScopes: ['docs'],
          },
        },
      },
    ], [{
      ...scopedTask,
      ownerId: LEAD_ID,
    }], LEAD_ID)

    expect(violations).toEqual([{
      kind: 'claim',
      taskId: 'task-1',
      code: 'TEAM_LEAD_SCOPE_CLAIM_FORBIDDEN',
    }])
  })
})
