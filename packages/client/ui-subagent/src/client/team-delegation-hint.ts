/** Infer whether teammate approval/policy:never is expected under Lead delegation. */

interface HistoryLike {
  readonly type: string
  readonly data?: unknown
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined
}

/**
 * Whether Lead history shows danger-full-access sandbox, so teammate
 * `approval/policy: never (delegation)` is expected rather than a denial.
 */
export function leadDelegatesFullAccess(events: readonly HistoryLike[]): boolean {
  for (const event of events) {
    if (event.type !== 'sandbox/mode') continue
    const mode = asRecord(event.data)?.mode
    if (mode === 'danger-full-access') return true
  }
  return false
}
