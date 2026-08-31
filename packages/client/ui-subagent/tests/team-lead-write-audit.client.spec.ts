/** foldLeadWriteViolations: Lead tool/call vs teammate writeScopes. */
import { describe, expect, it } from 'vitest'
import { foldLeadWriteViolations } from '../src/client/team-lead-write-audit.ts'

const LEAD_ID = 'lead-session'
const DESIGNER_ID = 'designer-session'

describe('foldLeadWriteViolations', () => {
  it('flags Lead writes inside an active teammate writeScope', () => {
    const violations = foldLeadWriteViolations([
      {
        type: 'tool/call',
        data: {
          name: 'write',
          arguments: JSON.stringify({ file_path: 'docs/notes-interface.md', contents: 'x' }),
        },
      },
    ], [{
      id: 't1',
      revision: 2,
      subject: 'Draft interface',
      description: 'docs contract',
      status: 'in_progress',
      ownerId: DESIGNER_ID,
      blockedBy: [],
      writeScopes: ['docs'],
    }], LEAD_ID, [{ id: DESIGNER_ID, name: 'designer' }])

    expect(violations).toEqual([{
      toolName: 'write',
      relPath: 'docs/notes-interface.md',
      taskId: 't1',
      scope: 'docs',
      ownerName: 'designer',
    }])
  })

  it('ignores completed tasks, Lead-owned tasks, and non-write tools', () => {
    const tasks = [{
      id: 'done',
      revision: 1,
      subject: 'done',
      description: 'done',
      status: 'completed' as const,
      ownerId: DESIGNER_ID,
      blockedBy: [],
      writeScopes: ['docs'],
    }, {
      id: 'lead-owned',
      revision: 1,
      subject: 'lead',
      description: 'lead',
      status: 'in_progress' as const,
      ownerId: LEAD_ID,
      blockedBy: [],
      writeScopes: ['src'],
    }]
    const events = [
      {
        type: 'tool/call',
        data: { name: 'read', arguments: JSON.stringify({ file_path: 'docs/x.md' }) },
      },
      {
        type: 'tool/call',
        data: { name: 'write', arguments: JSON.stringify({ file_path: 'docs/x.md' }) },
      },
      {
        type: 'tool/call',
        data: { name: 'write', arguments: JSON.stringify({ file_path: 'src/app.ts' }) },
      },
    ]
    expect(foldLeadWriteViolations(events, tasks, LEAD_ID, [])).toEqual([])
  })

  it('normalizes absolute-as-relative tool paths against known write scopes', () => {
    const violations = foldLeadWriteViolations([
      {
        type: 'tool/call',
        data: {
          name: 'write',
          arguments: JSON.stringify({
            file_path: 'Users/me/project/docs/notes-interface.md',
            contents: 'x',
          }),
        },
      },
    ], [{
      id: 't1',
      revision: 2,
      subject: 'Draft interface',
      description: 'docs contract',
      status: 'in_progress',
      ownerId: DESIGNER_ID,
      blockedBy: [],
      writeScopes: ['docs/notes-interface.md'],
    }], LEAD_ID, [{ id: DESIGNER_ID, name: 'designer' }])

    expect(violations).toEqual([{
      toolName: 'write',
      relPath: 'docs/notes-interface.md',
      taskId: 't1',
      scope: 'docs/notes-interface.md',
      ownerName: 'designer',
    }])
  })
})
