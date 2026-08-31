/** Read-only Team roster + task board folded from the Lead Session log. */

import { useEffect, useMemo, useState } from 'react'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import { IconChevronDownOutline14, IconChevronUpOutline14 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { NS } from './locales.ts'
import { leadSessionId, teamMemberTabs, teamStripVisible } from './team-model.ts'
import {
  foldTeamBoard, type TeamBoardMember, type TeamBoardState, type TeamBoardTask,
} from './team-board-model.ts'
import css from './TeamBoardPanel.module.css'

const POLL_MS = 2500

export interface TeamBoardPanelInjected {
  loadLeadHistory: (leadId: SessionId) => Promise<readonly { type: string; data?: unknown }[]>
}

export type TeamBoardPanelProps =
  PropsRuntime<'conversation.input.dock'>
  & InjectFace<TeamBoardPanelInjected>
  & PropsLocale<typeof NS>

/**
 * Collapsible read-only board above the composer: roster from catalog + tasks
 * from folded `team/task` events on the Lead log.
 */
export function TeamBoardPanel({
  sessionId, useSessions, useSession, loadLeadHistory, t,
}: TeamBoardPanelProps) {
  const leadId = useSessions(list => leadSessionId(list, sessionId))
  const visible = useSessions(list => teamStripVisible(list, sessionId))
  const preset = useSessions(list => list.byId[leadId]?.agentPreset)
  const catalogMembers = useSessions(list => teamMemberTabs(list, leadId))
  const running = useSession(s => s.running === true)
  const [open, setOpen] = useState(true)
  const [board, setBoard] = useState<TeamBoardState>({ members: [], tasks: [] })
  const incomplete = board.tasks.some(task =>
    task.status === 'pending' || task.status === 'in_progress',
  )

  useEffect(() => {
    if (preset !== 'team' && !visible) {
      setBoard({ members: [], tasks: [] })
      return
    }
    let cancelled = false
    let generation = 0
    const pull = async (): Promise<void> => {
      const mine = ++generation
      try {
        const events = await loadLeadHistory(leadId)
        if (cancelled || mine !== generation) return
        setBoard(foldTeamBoard(events))
      } catch {
        if (cancelled || mine !== generation) return
      }
    }
    void pull()
    // Keep polling while the Lead turn is live or shared work is still open.
    if (!running && !incomplete) return () => { cancelled = true }
    const timer = window.setInterval(() => { void pull() }, POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [incomplete, leadId, loadLeadHistory, preset, running, visible])

  const members = useMemo(() => {
    if (board.members.length > 0) return board.members
    return catalogMembers.map((member): TeamBoardMember => ({
      id: member.id,
      name: member.label,
      description: member.label,
      phase: member.running ? 'active' : 'provisioning',
    }))
  }, [board.members, catalogMembers])

  const tasks = board.tasks
  const show = preset === 'team'
  if (!show) return null

  const pending = tasks.filter(task => task.status === 'pending').length
  const active = tasks.filter(task => task.status === 'in_progress').length
  const done = tasks.filter(task => task.status === 'completed').length
  const ownerName = (task: TeamBoardTask): string => {
    if (task.ownerId === undefined) return t('board.unassigned')
    return members.find(member => member.id === task.ownerId)?.name ?? task.ownerId
  }

  return (
    <div className={css.root} data-team-board="">
      <button type="button" className={css.header} aria-expanded={open} onClick={() => { setOpen(value => !value) }}>
        <span className={css.title}>{t('board.title')}</span>
        <span className={css.meta}>
          {t('board.summary', {
            members: String(members.length),
            done: String(done),
            active: String(active),
            pending: String(pending),
          })}
        </span>
        <span className={css.chevron} aria-hidden>
          {open ? <IconChevronUpOutline14 /> : <IconChevronDownOutline14 />}
        </span>
      </button>
      {open && (
        <div className={css.body}>
          <section className={css.section} aria-label={t('board.roster')}>
            <div className={css.sectionTitle}>{t('board.roster')}</div>
            {members.length === 0 ? (
              <div className={css.empty}>{t('board.rosterEmpty')}</div>
            ) : (
              <ul className={css.list}>
                <li className={css.row}>
                  <span className={css.name}>{t('tab.lead')}</span>
                  <span className={`${css.badge} ${css.badgeLead}`}>{t('board.role.lead')}</span>
                </li>
                {members.map(member => (
                  <li key={member.id} className={css.row} title={member.description}>
                    <span className={css.name}>{member.name}</span>
                    <span className={`${css.badge} ${phaseClass(member.phase)}`}>
                      {t(`board.phase.${member.phase}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={css.section} aria-label={t('board.tasks')}>
            <div className={css.sectionTitle}>{t('board.tasks')}</div>
            {tasks.length === 0 ? (
              <div className={css.empty}>{t('board.tasksEmpty')}</div>
            ) : (
              <ul className={css.list}>
                {tasks.map(task => (
                  <li
                    key={task.id}
                    className={css.task}
                    title={[
                      task.description,
                      task.writeScopes.length > 0
                        ? `${t('board.scopes')}: ${task.writeScopes.join(', ')}`
                        : undefined,
                    ].filter(Boolean).join('\n')}
                  >
                    <span className={`${css.badge} ${statusClass(task.status)}`}>
                      {t(`board.status.${task.status}`)}
                    </span>
                    <span className={css.subject}>{task.subject}</span>
                    <span className={css.owner}>{ownerName(task)}</span>
                    {task.writeScopes.length > 0 && (
                      <span className={css.scopes}>{task.writeScopes.join(' · ')}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

function phaseClass(phase: TeamBoardMember['phase']): string {
  if (phase === 'failed') return css.badgeFailed as string
  if (phase === 'provisioning') return css.badgeProvisioning as string
  return css.badgeActive as string
}

function statusClass(status: TeamBoardTask['status']): string {
  if (status === 'completed') return css.badgeDone as string
  if (status === 'in_progress') return css.badgeActive as string
  if (status === 'pending') return css.badgePending as string
  return css.badgeFailed as string
}

/** Build the history loader from the live connection handle. */
export function createLeadHistoryLoader(
  getHandle: () => ConnectionHandle | undefined,
): TeamBoardPanelInjected['loadLeadHistory'] {
  return async (leadId) => {
    const handle = getHandle()
    if (handle === undefined) return []
    const { result } = await handle.api.sessions.history({
      sessionId: leadId,
      maxMessages: 400,
    })
    if (!result.ok) return []
    return result.value.events.map(entry => entry.event as { type: string; data?: unknown })
  }
}
