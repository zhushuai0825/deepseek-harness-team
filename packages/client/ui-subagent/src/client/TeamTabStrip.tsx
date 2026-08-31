import { useEffect } from 'react'
import {
  type ObservableSnapshot, type SessionId, type SessionListState, type SubagentAddress,
} from '@deepseek-ai/dsh-client-runtime/client'
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { NS } from './locales.ts'
import { leadSessionId, teamMemberTabs, teamStripVisible } from './team-model.ts'
import css from './TeamTabStrip.module.css'

/** Live chrome: overall-mode Lead and whether bottom tabs own teammate navigation. */
export interface TeamChromeState {
  overallLeadId: SessionId | null
  /** When true, Lead header hides the old "N 个子代理" catalog (bottom strip replaces it). */
  hideHeaderCatalog: boolean
}

/** Business verbs and the shared overall-mode source. */
export interface TeamTabStripInjected {
  hooks: { teamChrome: ObservableSnapshot<TeamChromeState> }
  openSession: (id: SessionId) => void
  openChild: (address: SubagentAddress) => void
  refresh: (parentSessionId: SessionId) => void
  showOverall: (leadId: SessionId) => void
  showMember: () => void
  setHeaderCatalogHidden: (hidden: boolean) => void
}

export type TeamTabStripProps =
  PropsRuntime<'conversation.input.dock'>
  & InjectFace<TeamTabStripInjected>
  & PropsLocale<typeof NS>

type TabId = 'overall' | 'lead' | SessionId

function listSlice(list: SessionListState, sessionId: SessionId) {
  return {
    leadId: leadSessionId(list, sessionId),
    members: teamMemberTabs(list, leadSessionId(list, sessionId)),
    visible: teamStripVisible(list, sessionId),
    leadRunning: list.byId[leadSessionId(list, sessionId)]?.running === true,
  }
}

function sameSlice(left: ReturnType<typeof listSlice>, right: ReturnType<typeof listSlice>): boolean {
  return left.leadId === right.leadId
    && left.visible === right.visible
    && left.leadRunning === right.leadRunning
    && left.members.length === right.members.length
    && left.members.every((member, index) => {
      const other = right.members[index]
      return other !== undefined
        && member.id === other.id
        && member.label === other.label
        && member.running === other.running
        && member.address?.mode === other.address?.mode
    })
}

/**
 * Bottom card strip: overall merged timeline, Lead, and each teammate.
 * @param props - session kit, catalog navigation, and overall-mode chrome.
 * @returns the strip, or null when this session has no teammates.
 */
export function TeamTabStrip({
  sessionId, useSessions, useTeamChrome, openSession, openChild, refresh,
  showOverall, showMember, setHeaderCatalogHidden, t,
}: TeamTabStripProps) {
  const slice = useSessions(list => listSlice(list, sessionId), sameSlice)
  const overallLeadId = useTeamChrome(state => state.overallLeadId)
  // Overall only sticks while the Lead session is on stage. Leaving Lead through
  // the header lineage (or any other navigator) must drop the merged view so
  // the strip selection stays honest.
  const overallActive = overallLeadId === slice.leadId && sessionId === slice.leadId
  const selected: TabId = overallActive
    ? 'overall'
    : sessionId === slice.leadId ? 'lead' : sessionId

  useEffect(() => {
    if (!slice.visible) return
    refresh(slice.leadId)
  }, [refresh, slice.leadId, slice.visible])

  // Bottom tabs replace the Lead header catalog; clear on leave so sessions
  // without a strip keep the legacy "N 个子代理" entry.
  useEffect(() => {
    if (!slice.visible) {
      setHeaderCatalogHidden(false)
      return
    }
    setHeaderCatalogHidden(true)
    return () => { setHeaderCatalogHidden(false) }
  }, [setHeaderCatalogHidden, slice.visible])

  useEffect(() => {
    if (overallLeadId === null) return
    if (sessionId === overallLeadId) return
    showMember()
  }, [overallLeadId, sessionId, showMember])

  if (!slice.visible) return null

  const selectOverall = (): void => {
    showOverall(slice.leadId)
    if (sessionId !== slice.leadId) openSession(slice.leadId)
  }
  const selectLead = (): void => {
    showMember()
    if (sessionId !== slice.leadId) openSession(slice.leadId)
  }
  const selectMember = (member: (typeof slice.members)[number]): void => {
    showMember()
    if (member.address !== undefined) openChild(member.address)
    else openSession(member.id)
  }

  return (
    <div className={css.strip} role="tablist" aria-label={t('tab.strip.aria')}>
      <TabCard
        selected={selected === 'overall'}
        label={t('tab.overall')}
        onSelect={selectOverall}
      />
      <TabCard
        selected={selected === 'lead'}
        label={t('tab.lead')}
        running={slice.leadRunning}
        onSelect={selectLead}
      />
      {slice.members.map(member => (
        <TabCard
          key={member.id}
          selected={selected === member.id}
          label={member.label}
          running={member.running}
          onSelect={() => { selectMember(member) }}
        />
      ))}
    </div>
  )
}

function TabCard({
  selected, label, running = false, onSelect,
}: {
  selected: boolean
  label: string
  running?: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      aria-label={label}
      title={label}
      className={`${css.card} ${selected ? css.cardSelected : ''}`}
      onClick={onSelect}
    >
      {running && <StateDot state="ongoing" />}
      <span className={css.label}>{label}</span>
    </button>
  )
}
