/** Fold Lead task-board violations (claim/complete) for UI warnings. */

import type { TeamBoardTask } from './team-board-model.ts'

interface HistoryLike {
  readonly type: string
  readonly data?: unknown
}

export interface LeadTaskViolation {
  readonly kind: 'claim' | 'complete'
  readonly taskId: string
  readonly code: string
}

const LEAD_TASK_ERROR_CODES = new Set([
  'TEAM_LEAD_SCOPE_CLAIM_FORBIDDEN',
  'TEAM_LEAD_COMPLETE_FORBIDDEN',
  'TEAM_TASK_CONTRACT_VIOLATION',
])

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined
}

function parseToolArgs(raw: unknown): Record<string, unknown> | undefined {
  if (typeof raw !== 'string' || raw.length === 0) return undefined
  try {
    return JSON.parse(raw) as Record<string, unknown>
  } catch {
    return undefined
  }
}

function toolResultText(data: Record<string, unknown>): { readonly isError: boolean; readonly text: string } {
  const message = asRecord(data.message)
  if (message === undefined) return { isError: false, text: '' }
  const content = message.content
  if (!Array.isArray(content)) return { isError: false, text: '' }
  let isError = false
  const parts: string[] = []
  for (const block of content) {
    const record = asRecord(block)
    if (record?.type !== 'tool-result') continue
    if (record.isError === true) isError = true
    const inner = record.content
    if (!Array.isArray(inner)) continue
    for (const piece of inner) {
      const textBlock = asRecord(piece)
      if (textBlock?.type === 'text' && typeof textBlock.text === 'string') {
        parts.push(textBlock.text)
      }
    }
  }
  return { isError, text: parts.join('\n') }
}

function extractErrorCode(text: string): string | undefined {
  for (const code of LEAD_TASK_ERROR_CODES) {
    if (text.includes(code)) return code
  }
  return undefined
}

function taskById(tasks: readonly TeamBoardTask[], taskId: string): TeamBoardTask | undefined {
  return tasks.find(task => task.id === taskId)
}

/**
 * Detect blocked Lead claim/complete attempts and anomalous scoped Lead ownership.
 * @param events - Lead session history in log order.
 * @param tasks - folded task board state.
 * @param leadId - Lead session id.
 */
export function foldLeadTaskViolations(
  events: readonly HistoryLike[],
  tasks: readonly TeamBoardTask[],
  leadId: string,
): readonly LeadTaskViolation[] {
  const violations: LeadTaskViolation[] = []
  const pendingCalls = new Map<string, { readonly kind: 'claim' | 'complete'; readonly taskId: string }>()

  for (const event of events) {
    const data = asRecord(event.data)
    if (data === undefined) continue

    if (event.type === 'tool/call') {
      const toolName = data.name
      if (toolName !== 'team_task_update') continue
      const args = parseToolArgs(data.arguments ?? data.argsRaw)
      if (args === undefined) continue
      const action = args.action
      if (action !== 'claim' && action !== 'complete') continue
      const taskId = typeof args.task_id === 'string' ? args.task_id : undefined
      if (taskId === undefined) continue
      const task = taskById(tasks, taskId)
      if (task === undefined) continue
      if (action === 'claim' && task.writeScopes.length > 0) {
        violations.push({ kind: 'claim', taskId, code: 'TEAM_LEAD_SCOPE_CLAIM_FORBIDDEN' })
      }
      if (action === 'complete' && task.ownerId !== undefined && task.ownerId !== leadId) {
        violations.push({ kind: 'complete', taskId, code: 'TEAM_LEAD_COMPLETE_FORBIDDEN' })
      }
      const callId = typeof data.callId === 'string' ? data.callId : undefined
      if (callId !== undefined) pendingCalls.set(callId, { kind: action, taskId })
      continue
    }

    if (event.type === 'tool/result') {
      const callIdRecord = asRecord(asRecord(data.message)?.source)
      const callId = typeof callIdRecord?.callId === 'string' ? callIdRecord.callId : undefined
      const pending = callId === undefined ? undefined : pendingCalls.get(callId)
      const { isError, text } = toolResultText(data)
      if (!isError) continue
      const code = extractErrorCode(text)
      if (code === undefined) continue
      violations.push({
        kind: pending?.kind ?? (code === 'TEAM_LEAD_SCOPE_CLAIM_FORBIDDEN' ? 'claim' : 'complete'),
        taskId: pending?.taskId ?? 'unknown',
        code,
      })
      continue
    }

    if (event.type === 'team/task') {
      const taskRecord = asRecord(asRecord(data.task))
      const ownerId = typeof taskRecord?.ownerId === 'string' ? taskRecord.ownerId : undefined
      const status = taskRecord?.status
      const writeScopes = Array.isArray(taskRecord?.writeScopes)
        ? taskRecord.writeScopes.filter((scope): scope is string => typeof scope === 'string')
        : []
      const taskId = typeof taskRecord?.id === 'string' ? taskRecord.id : undefined
      if (taskId === undefined) continue
      if (status === 'in_progress' && ownerId === leadId && writeScopes.length > 0) {
        violations.push({ kind: 'claim', taskId, code: 'TEAM_LEAD_SCOPE_CLAIM_FORBIDDEN' })
      }
    }
  }

  const seen = new Set<string>()
  return violations.filter((violation) => {
    const key = `${violation.kind}:${violation.taskId}:${violation.code}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
