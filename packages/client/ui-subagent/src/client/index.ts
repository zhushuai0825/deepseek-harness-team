/** Web subagent catalog, navigation, addressed-session composer, and team chrome. */
import type {
  ClientContext, SessionId, SubagentAddress,
} from '@deepseek-ai/dsh-client-runtime/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { ComposerChainProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { SubagentHeaderLineage, type SubagentCatalogInjected } from './SubagentHeaderLineage.tsx'
import {
  SubagentReadOnlyComposer, type SubagentReadOnlyMatch,
} from './SubagentReadOnlyComposer.tsx'
import { TeamTabStrip, type TeamChromeState, type TeamTabStripInjected } from './TeamTabStrip.tsx'
import {
  TeamOverallFlow, type ChildHistoryPage, type TeamOverallFlowInjected,
} from './TeamOverallFlow.tsx'
import {
  TeamBoardPanel, createLeadHistoryLoader, type TeamBoardPanelInjected,
} from './TeamBoardPanel.tsx'
import {
  TeamHealthBanner, type TeamHealthBannerInjected,
} from './TeamHealthBanner.tsx'
import { createHostTeamProbe } from './team-health.ts'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import { en, NS, zh, type SubagentKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Subagent catalog and read-only composer copy. */
    'subagent': SubagentKey
  }
}

export type {
  SubagentCatalogInjected, SubagentHeaderLineageProps,
} from './SubagentHeaderLineage.tsx'
export type {
  SubagentReadOnlyComposerProps, SubagentReadOnlyMatch,
} from './SubagentReadOnlyComposer.tsx'

/** Required services for conversation slots, session navigation, and child history. */
export const inject = ['sessions', 'slots', 'locale', 'connection']

/** Claim the composer for one-shot history or an unavailable continuation owner. */
function selectReadOnlySubagent(owner: ComposerChainProps): SubagentReadOnlyMatch | null {
  const subagent = owner.session?.subagent
  if (subagent === undefined || subagent === null) return null
  if (subagent.address.mode === 'one-shot') return { reason: 'one-shot' }
  if (subagent.parentAvailable) return null
  // A RUNNING parent-offline continuable child keeps the default composer:
  // its input is disabled there, but the same primary Stop stays available so
  // the child can be interrupted. Once it stops, this takeover returns.
  return owner.session?.running === true ? null : { reason: 'parent-unavailable' }
}

/**
 * Client plugin body: register the subagent catalog, read-only composer, and team chrome.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-subagent: dictionaries')
  const sessions = ctx.sessions
  const teamChrome = createSnapshotStore<TeamChromeState>({
    overallLeadId: null,
    hideHeaderCatalog: false,
  })
  ctx.provide('teamFlowChrome', teamChrome)
  const loadLeadHistory = createLeadHistoryLoader(
    () => ctx.get('connection') as ConnectionHandle | undefined,
  )
  const probeHostTeam = createHostTeamProbe(() => ctx.get('remote'))
  const catalogActions = (_parentSessionId: SessionId): SubagentCatalogInjected => ({
    hooks: { teamChrome },
    openChild(address: SubagentAddress) {
      sessions.openSubagent(address)
    },
    refresh(parentSessionId: SessionId) {
      void sessions.refreshSubagents(parentSessionId)
    },
    setCatalogOpen(parentSessionId: SessionId, open: boolean) {
      sessions.setSubagentCatalogOpen(parentSessionId, open)
    },
  })
  const teamTabActions = (_sessionId: SessionId): TeamTabStripInjected => ({
    hooks: { teamChrome },
    openSession(id) {
      sessions.open(id)
    },
    openChild(address) {
      sessions.openSubagent(address)
    },
    refresh(parentSessionId) {
      void sessions.refreshSubagents(parentSessionId)
    },
    showOverall(leadId) {
      teamChrome.update((draft) => { draft.overallLeadId = leadId })
    },
    showMember() {
      teamChrome.update((draft) => { draft.overallLeadId = null })
    },
    setHeaderCatalogHidden(hidden) {
      teamChrome.update((draft) => { draft.hideHeaderCatalog = hidden })
    },
  })
  const teamFlowActions = (_sessionId: SessionId): TeamOverallFlowInjected => ({
    hooks: { teamChrome },
    refreshRoster(leadId) {
      void sessions.refreshSubagents(leadId)
    },
    async loadChildHistory(address): Promise<ChildHistoryPage> {
      const handle = ctx.get('connection') as ConnectionHandle | undefined
      if (handle === undefined) return { ok: false, message: 'connection unavailable' }
      try {
        const { result } = await handle.api.subagents.history({
          ...address,
          maxMessages: 200,
        })
        if (!result.ok) return { ok: false, message: result.error.message }
        return { ok: true, events: result.value.events.map(entry => entry.event) }
      } catch (error) {
        return {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        }
      }
    },
  })
  const teamBoardActions = (_sessionId: SessionId): TeamBoardPanelInjected => ({
    loadLeadHistory,
  })
  const teamHealthActions = (_sessionId: SessionId): TeamHealthBannerInjected => ({
    probeHostTeam,
    loadLeadHistory,
  })
  ctx.slots.inject(
    'conversation.session.header.lineage',
    () => ctx.slots.register({
      name: 'conversation.session.header.lineage',
      locale: NS,
      inject: catalogActions,
    }, SubagentHeaderLineage),
  )
  ctx.slots.inject(
    'conversation.composer',
    () => ctx.slots.register({
      name: 'conversation.composer',
      priority: -10,
      locale: NS,
      select: selectReadOnlySubagent,
    }, SubagentReadOnlyComposer),
  )
  ctx.slots.inject(
    'conversation.input.dock',
    () => ctx.slots.register({
      name: 'conversation.input.dock',
      id: 'team-health',
      order: -30,
      locale: NS,
      inject: teamHealthActions,
    }, TeamHealthBanner),
  )
  ctx.slots.inject(
    'conversation.input.dock',
    () => ctx.slots.register({
      name: 'conversation.input.dock',
      id: 'team-board',
      order: -20,
      locale: NS,
      inject: teamBoardActions,
    }, TeamBoardPanel),
  )
  ctx.slots.inject(
    'conversation.input.dock',
    () => ctx.slots.register({
      name: 'conversation.input.dock',
      id: 'team-tabs',
      // Above todo/queue so teammate names stay visible without competing for
      // the composer footer band.
      order: -10,
      locale: NS,
      inject: teamTabActions,
    }, TeamTabStrip),
  )
  ctx.slots.inject(
    'conversation.chat.flow',
    () => ctx.slots.register({
      name: 'conversation.chat.flow',
      locale: NS,
      inject: teamFlowActions,
    }, TeamOverallFlow),
  )
}
