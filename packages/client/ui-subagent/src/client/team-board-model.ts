/** Pure fold of Lead Session `team/task` + `team/member` events for the read-only Web board. */

export interface TeamBoardMember {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly phase: 'provisioning' | 'active' | 'failed'
  readonly error?: string
}

export interface TeamBoardTask {
  readonly id: string
  readonly revision: number
  readonly subject: string
  readonly description: string
  readonly status: 'pending' | 'in_progress' | 'completed' | 'deleted'
  readonly ownerId?: string
  readonly blockedBy: readonly string[]
  readonly writeScopes: readonly string[]
}

export interface TeamBoardState {
  readonly members: readonly TeamBoardMember[]
  readonly tasks: readonly TeamBoardTask[]
}

interface HistoryLike {
  readonly type: string
  readonly data?: unknown
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((entry): entry is string => typeof entry === 'string')
}

/**
 * Fold Lead history events into the latest non-deleted roster and task board.
 * @param events - chronological Session events (any prefix; non-team types ignored).
 */
export function foldTeamBoard(events: readonly HistoryLike[]): TeamBoardState {
  const members = new Map<string, TeamBoardMember>()
  const tasks = new Map<string, TeamBoardTask>()

  for (const event of events) {
    const data = asRecord(event.data)
    if (data === undefined) continue
    if (event.type === 'team/member') {
      const member = asRecord(data.member)
      if (member === undefined) continue
      const id = asString(member.id)
      const name = asString(member.name)
      const description = asString(member.description)
      const phase = member.phase
      if (id === undefined || name === undefined || description === undefined) continue
      if (phase !== 'provisioning' && phase !== 'active' && phase !== 'failed') continue
      const error = asString(member.error)
      members.set(id, {
        id,
        name,
        description,
        phase,
        ...error === undefined ? {} : { error },
      })
      continue
    }
    if (event.type === 'team/task') {
      const task = asRecord(data.task)
      if (task === undefined) continue
      const id = asString(task.id)
      const revision = asNumber(task.revision)
      const subject = asString(task.subject)
      const description = asString(task.description)
      const status = task.status
      if (id === undefined || revision === undefined || subject === undefined || description === undefined) continue
      if (
        status !== 'pending'
        && status !== 'in_progress'
        && status !== 'completed'
        && status !== 'deleted'
      ) continue
      const ownerId = asString(task.ownerId)
      tasks.set(id, {
        id,
        revision,
        subject,
        description,
        status,
        blockedBy: asStringArray(task.blockedBy),
        writeScopes: asStringArray(task.writeScopes),
        ...ownerId === undefined ? {} : { ownerId },
      })
    }
  }

  return {
    members: [...members.values()],
    tasks: [...tasks.values()].filter(task => task.status !== 'deleted'),
  }
}

/** Whether the board has anything worth showing. */
export function teamBoardVisible(state: TeamBoardState): boolean {
  return state.members.length > 0 || state.tasks.length > 0
}
