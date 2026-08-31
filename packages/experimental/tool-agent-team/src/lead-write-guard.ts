/** Deny Lead writes into teammate-owned task writeScopes. */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { TeamService } from '@deepseek-ai/dsh-experimental-agent-team'
import { pathMatchesWriteScope, workspaceRelativePath } from '@deepseek-ai/dsh-experimental-agent-team'
import type { PreToolDecision, ToolExecution } from '@deepseek-ai/dsh-tools'

const WRITE_TOOL_NAMES = new Set(['write', 'edit', 'apply_patch', 'Write', 'Edit'])

interface ProtectedScope {
  readonly taskId: string
  readonly scope: string
  readonly ownerName: string | undefined
}

/**
 * Register a scoped pre-execute guard on the Lead agent that blocks writes into
 * active teammate task writeScopes.
 * @param scoped - the Lead agent scope.
 * @param ctx - host context carrying {@link TeamService}.
 * @returns disposer for the listener.
 */
export function installLeadWriteGuard(scoped: Context, ctx: Context): () => void {
  return scoped.on('tools/pre-execute', async (exec, next): Promise<PreToolDecision> => {
    const agent = exec.agent
    if (agent === undefined) return next()
    const teams = ctx.agentTeams
    const membership = teams.tryMembership(agent)
    if (membership === undefined || membership.role !== 'lead') return next()
    if (!WRITE_TOOL_NAMES.has(exec.name)) return next()

    const relPath = extractWritePath(agent, exec)
    if (relPath === undefined) return next()

    const violation = findProtectedScopeViolation(teams, membership.root, relPath)
    if (violation === undefined) return next()

    const owner = violation.ownerName ?? 'teammate'
    return {
      kind: 'deny',
      reason:
        `Team policy: Lead must not write "${relPath}" (${owner}'s writeScope on ${violation.taskId}). `
        + 'Use followup_task to unblock the owner instead of writing their scope.',
    }
  })
}

/** Parse one filesystem write tool call into a workspace-relative path. */
function extractWritePath(agent: Agent, exec: ToolExecution): string | undefined {
  const cwd = agent.session.header.cwd
  if (cwd === undefined) return undefined
  let args: Record<string, unknown>
  if (typeof exec.arguments === 'string') {
    try {
      args = JSON.parse(exec.arguments) as Record<string, unknown>
    } catch {
      return undefined
    }
  } else if (typeof exec.arguments === 'object' && exec.arguments !== null) {
    args = exec.arguments as Record<string, unknown>
  } else {
    return undefined
  }
  const raw = args.file_path ?? args.path ?? args.target_file
  if (typeof raw !== 'string' || raw.length === 0) return undefined
  return workspaceRelativePath(cwd, raw)
}

/** Find the first active teammate scope that contains `relPath`. */
function findProtectedScopeViolation(
  teams: TeamService,
  root: Agent,
  relPath: string,
): ProtectedScope | undefined {
  for (const task of teams.listTasks(root)) {
    if (task.status === 'deleted' || task.status === 'completed') continue
    if (task.ownerName === 'lead') continue
    for (const scope of task.writeScopes) {
      if (pathMatchesWriteScope(relPath, scope)) {
        return { taskId: task.id, scope, ownerName: task.ownerName }
      }
    }
  }
  return undefined
}
