/** Fold Lead write tools against teammate task writeScopes for UI warnings. */

import type { TeamBoardTask } from './team-board-model.ts'

interface HistoryLike {
  readonly type: string
  readonly data?: unknown
}

const WRITE_TOOL_NAMES = new Set(['write', 'edit', 'apply_patch', 'Write', 'Edit'])

export interface LeadWriteViolation {
  readonly toolName: string
  readonly relPath: string
  readonly taskId: string
  readonly scope: string
  readonly ownerName: string | undefined
}

function scopesOverlap(left: string, right: string): boolean {
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`)
}

/**
 * Detect Lead tool calls that wrote inside an active teammate task writeScope.
 * @param events - Lead session history in log order.
 * @param tasks - folded task board state.
 */
export function foldLeadWriteViolations(
  events: readonly HistoryLike[],
  tasks: readonly TeamBoardTask[],
  leadId: string,
  members: readonly { readonly id: string; readonly name: string }[],
): readonly LeadWriteViolation[] {
  const ownerNameOf = (ownerId: string | undefined): string | undefined => {
    if (ownerId === undefined) return undefined
    if (ownerId === leadId) return 'lead'
    return members.find(member => member.id === ownerId)?.name
  }
  const knownScopes = tasks.flatMap(task => task.writeScopes)
  const protectedScopes = tasks.flatMap((task) => {
    if (task.status === 'deleted' || task.status === 'completed') return []
    if (task.ownerId === leadId) return []
    return task.writeScopes.map(scope => ({
      taskId: task.id,
      scope,
      ownerName: ownerNameOf(task.ownerId),
    }))
  })
  if (protectedScopes.length === 0) return []

  const violations: LeadWriteViolation[] = []
  for (const event of events) {
    if (event.type !== 'tool/call') continue
    const data = event.data as { name?: string; arguments?: string; argsRaw?: string }
    const toolName = data.name
    if (toolName === undefined || !WRITE_TOOL_NAMES.has(toolName)) continue
    const rawArgs = data.arguments ?? data.argsRaw
    if (typeof rawArgs !== 'string') continue
    let args: Record<string, unknown>
    try {
      args = JSON.parse(rawArgs) as Record<string, unknown>
    } catch {
      continue
    }
    const rawPath = args.file_path ?? args.path ?? args.target_file
    if (typeof rawPath !== 'string' || rawPath.length === 0) continue
    const relPath = normalizeRelativePath(rawPath, knownScopes)
    if (relPath === undefined) continue
    for (const entry of protectedScopes) {
      if (scopesOverlap(relPath, entry.scope)) {
        violations.push({
          toolName,
          relPath,
          taskId: entry.taskId,
          scope: entry.scope,
          ownerName: entry.ownerName,
        })
        break
      }
    }
  }
  return violations
}

/** Best-effort workspace-relative path for audit (handles absolute-as-relative tool paths). */
function normalizeRelativePath(rawPath: string, knownScopes: readonly string[]): string | undefined {
  const normalized = rawPath.trim().replace(/[ \t\u00a0]+$/u, '').replaceAll('\\', '/').replace(/^\.\//u, '').replace(/\/+$/u, '')
  if (normalized.length === 0) return undefined
  for (const scope of knownScopes) {
    if (normalized === scope || normalized.endsWith(`/${scope}`)) return scope
  }
  if (!normalized.startsWith('/') && !/^[A-Za-z]:[/\\]/u.test(rawPath) && !normalized.includes('..')) {
    return normalized
  }
  const parts = normalized.split('/').filter(Boolean)
  return parts.length === 0 ? undefined : parts.join('/')
}
