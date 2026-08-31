import { useEffect, useMemo, useRef, useState } from 'react'
import {
  type ObservableSnapshot, type SessionId, type SubagentAddress,
} from '@deepseek-ai/dsh-client-runtime/client'
import {
  DisclosureRow, IconThinkOutline14, MarkdownText, MessageText, StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { NS } from './locales.ts'
import type { TeamChromeState } from './TeamTabStrip.tsx'
import {
  itemsFromEvents, itemsFromNodes, mergeTeamItems, teamMemberTabs,
  type HistoryLikeEvent, type TeamFlowItem, type TeamMemberTab,
} from './team-model.ts'
import css from './TeamOverallFlow.module.css'

const POLL_MS = 2500

export type ChildHistoryPage = {
  readonly ok: true
  readonly events: readonly HistoryLikeEvent[]
} | {
  readonly ok: false
  readonly message: string
}

/** History loader and the shared overall-mode source. */
export interface TeamOverallFlowInjected {
  hooks: { teamChrome: ObservableSnapshot<TeamChromeState> }
  loadChildHistory: (address: SubagentAddress) => Promise<ChildHistoryPage>
  /** Soft push: refresh Lead catalog when Overall opens / member activity moves. */
  refreshRoster: (leadId: SessionId) => void
}

export type TeamOverallFlowProps =
  PropsRuntime<'conversation.chat.flow'>
  & InjectFace<TeamOverallFlowInjected>
  & PropsLocale<typeof NS>

interface ChildPage {
  readonly items: readonly TeamFlowItem[]
  readonly error?: string
}

/**
 * Merged chronological transcript of Lead plus every teammate.
 * @param props - live Lead snapshot, catalog members, and child history loader.
 * @returns the merged flow, or null when overall mode is off for this session.
 */
export function TeamOverallFlow({
  sessionId, useSession, useSessions, useTeamChrome, loadChildHistory, refreshRoster, t,
}: TeamOverallFlowProps) {
  const overallLeadId = useTeamChrome(state => state.overallLeadId)
  const active = overallLeadId === sessionId
  const leadLabel = useSessions(list => list.byId[sessionId]?.displayTitle) ?? t('tab.lead')
  const membersLive = useSessions(list => teamMemberTabs(list, sessionId), sameMembers)
  // Stabilize for effect deps: some session-list selectors allocate a fresh
  // array every read even when the equality fn would keep the previous value.
  const membersRef = useRef(membersLive)
  if (!sameMembers(membersRef.current, membersLive)) membersRef.current = membersLive
  const members = membersRef.current
  // Catalog / list mux updates bump this without a full members identity change.
  const memberPulse = useSessions((list) => {
    return teamMemberTabs(list, sessionId)
      .map((member) => {
        const updatedAt = list.byId[member.id]?.updatedAt ?? 0
        return `${member.id}:${member.running ? 1 : 0}:${updatedAt}`
      })
      .join('|')
  })
  const nodes = useSession(snapshot => snapshot.nodes)
  const partial = useSession(snapshot => snapshot.partial)
  const [childPages, setChildPages] = useState<ReadonlyMap<SessionId, ChildPage>>(() => new Map())

  const leadItems = useMemo(
    () => itemsFromNodes(sessionId, leadLabel, nodes, partial),
    [leadLabel, nodes, partial, sessionId],
  )

  useEffect(() => {
    if (!active) {
      setChildPages(prev => (prev.size === 0 ? prev : new Map()))
      return
    }
    refreshRoster(sessionId)
    let cancelled = false
    let generation = 0
    const pull = async (): Promise<void> => {
      const mine = ++generation
      const next = new Map<SessionId, ChildPage>()
      await Promise.all(members.map(async (member) => {
        if (member.address === undefined) return
        const page = await loadChildHistory(member.address)
        if (cancelled || mine !== generation) return
        next.set(member.id, page.ok
          ? { items: itemsFromEvents(member.id, member.label, page.events) }
          : { items: [], error: page.message })
      }))
      // Drop stale completions so a slow earlier poll cannot overwrite a newer one.
      if (!cancelled && mine === generation) setChildPages(next)
    }
    void pull()
    const running = members.some(member => member.running)
    // Fallback poll while a teammate is live; memberPulse covers push-like refreshes.
    if (!running) return () => { cancelled = true }
    const timer = window.setInterval(() => { void pull() }, POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [active, loadChildHistory, memberPulse, members, refreshRoster, sessionId])

  const items = useMemo(() => {
    const groups = [leadItems]
    for (const member of members) {
      groups.push([...(childPages.get(member.id)?.items ?? [])])
    }
    return mergeTeamItems(groups)
  }, [childPages, leadItems, members])

  if (!active) return null

  const errors = members.flatMap((member) => {
    const error = childPages.get(member.id)?.error
    return error === undefined ? [] : [{ label: member.label, error }]
  })

  return (
    <div className={css.root} data-team-overall="">
      {errors.map(entry => (
        <div key={entry.label} className={css.error} role="alert">
          {t('overall.error', { label: entry.label, message: entry.error })}
        </div>
      ))}
      {items.length === 0 && (
        <div className={css.hint}>{t('overall.empty')}</div>
      )}
      {items.map(item => (
        <FlowItem key={item.key} item={item} t={t} />
      ))}
    </div>
  )
}

function sameMembers(left: readonly TeamMemberTab[], right: readonly TeamMemberTab[]): boolean {
  return left.length === right.length && left.every((member, index) => {
    const other = right[index]
    return other !== undefined
      && member.id === other.id
      && member.label === other.label
      && member.running === other.running
      && member.address?.mode === other.address?.mode
  })
}

function FlowItem({
  item, t,
}: {
  item: TeamFlowItem
  t: TeamOverallFlowProps['t']
}) {
  if (item.kind === 'user') {
    return (
      <div className={css.item} data-team-agent={item.agentLabel}>
        <span className={css.agent} title={item.agentLabel}>{item.agentLabel}</span>
        <div className={css.user}>
          <MessageText text={item.text ?? ''} />
        </div>
      </div>
    )
  }
  return (
    <div className={css.item} data-team-agent={item.agentLabel}>
      <span className={css.agent} title={item.agentLabel}>
        {item.running && <StateDot state="ongoing" />}
        {item.agentLabel}
      </span>
      <div className={css.body}>
        {item.reasoning !== undefined && (
          <ThinkBlock text={item.reasoning} running={item.running === true} title={t('think.title')} />
        )}
        {item.tools !== undefined && item.tools.length > 0 && (
          <div className={css.tools}>
            {item.tools.map((name, index) => (
              <span key={`${name}:${index}`} className={css.tool}>{name}</span>
            ))}
          </div>
        )}
        {item.text !== undefined && (
          <div className={css.answer}>
            <MarkdownText
              text={item.text}
              streaming={item.running === true}
              codeLabels={{ copyLabel: t('copy'), copiedLabel: t('copied') }}
            />
          </div>
        )}
      </div>
    </div>
  )
}

function ThinkBlock({ text, running, title }: { text: string; running: boolean; title: string }) {
  const [open, setOpen] = useState(false)
  const summaryRef = useRef<HTMLSpanElement>(null)
  const summary = (running ? lastLine(text) : firstLine(text)) || title

  useEffect(() => {
    const element = summaryRef.current
    if (element === null) return
    element.scrollLeft = running ? element.scrollWidth - element.clientWidth : 0
  }, [running, summary])

  return (
    <div className={css.think} data-state={running ? 'running' : 'ok'}>
      <DisclosureRow
        rowClassName={css.thinkRow}
        titleClassName={css.thinkTitle}
        icon={<IconThinkOutline14 size={14} />}
        title={title}
        open={open}
        expandable
        expandOnRowClick
        onToggle={() => { setOpen(value => !value) }}
        collapsedContent={(
          <>
            <span className={css.thinkDot} aria-hidden />
            <span ref={summaryRef} className={css.thinkSummary} data-follow-end={running || undefined}>
              {summary}
            </span>
          </>
        )}
      >
        <div className={css.thinkBody}>{text}</div>
      </DisclosureRow>
    </div>
  )
}

function firstLine(text: string): string {
  const line = text.split(/\r\n|\r|\n|\u2028|\u2029/, 1)[0] ?? text
  return line.replace(/\s+/g, ' ').trim()
}

function lastLine(text: string): string {
  const parts = text.trimEnd().split(/\r\n|\r|\n|\u2028|\u2029/)
  const line = parts[parts.length - 1] ?? text
  return line.replace(/\s+/g, ' ').trim()
}
