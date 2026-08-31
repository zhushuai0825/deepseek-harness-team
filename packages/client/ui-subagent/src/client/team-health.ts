/** Build Host Team health probes from soft Remote inventory access. */

/**
 * Probe whether `@deepseek-ai/dsh-experimental-agent-team` is mounted and enabled.
 * Returns `undefined` when the inventory Remote is unavailable or the call fails.
 */
export function createHostTeamProbe(
  getRemote: () => unknown,
): () => Promise<boolean | undefined> {
  return async () => {
    const remote = getRemote() as {
      pluginInventory?: {
        list: () => Promise<
          | { ok: true; value: { entries: readonly InventoryRow[] } }
          | { ok: false }
        >
      }
    } | undefined
    const list = remote?.pluginInventory?.list
    if (list === undefined) return undefined
    try {
      const result = await list()
      if (!result.ok) return undefined
      return result.value.entries.some(isActiveAgentTeam)
    } catch {
      return undefined
    }
  }
}

interface InventoryRow {
  readonly entryId: string
  readonly moduleName: string
  readonly enabled: boolean
  readonly fiberPhase: string | null
}

function isActiveAgentTeam(entry: InventoryRow): boolean {
  if (!entry.enabled) return false
  if (entry.fiberPhase === 'failed' || entry.fiberPhase === 'unloading') return false
  const id = String(entry.entryId)
  return (
    entry.moduleName.includes('experimental-agent-team')
    || id === 'agent-team'
    || id.includes('agent-team')
  )
}
