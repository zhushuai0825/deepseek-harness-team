/** Sticky compliance / health notices for Team Mode. */

import { useEffect, useMemo, useState } from 'react'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { NS } from './locales.ts'
import { leadSessionId, teamMemberTabs } from './team-model.ts'
import { foldTeamBoard } from './team-board-model.ts'
import { leadDelegatesFullAccess } from './team-delegation-hint.ts'
import { foldLeadTaskViolations } from './team-lead-task-audit.ts'
import { foldLeadWriteViolations } from './team-lead-write-audit.ts'
import css from './TeamHealthBanner.module.css'

const POLL_MS = 2500

export interface TeamHealthBannerInjected {
  /** Probe whether the host `agent-team` plugin is present; undefined = unknown. */
  probeHostTeam: () => Promise<boolean | undefined>
  loadLeadHistory: (leadId: SessionId) => Promise<readonly { type: string; data?: unknown }[]>
}

export type TeamHealthBannerProps =
  PropsRuntime<'conversation.input.dock'>
  & InjectFace<TeamHealthBannerInjected>
  & PropsLocale<typeof NS>

/**
 * Banner when Team Mode is on but the host/tools/roster look unhealthy.
 * @returns null when nothing to warn about.
 */
export function TeamHealthBanner({
  sessionId, useSessions, useSession, probeHostTeam, loadLeadHistory, t,
}: TeamHealthBannerProps) {
  const leadId = useSessions(list => leadSessionId(list, sessionId))
  const preset = useSessions(list => list.byId[leadId]?.agentPreset)
  const members = useSessions(list => teamMemberTabs(list, leadId))
  const blank = useSession(s => s.blank === true)
  const running = useSession(s => s.running === true)
  const turnCount = useSession(s => s.turnEnds.size)
  const [hostMounted, setHostMounted] = useState<boolean | undefined>(undefined)
  const [leadWriteCount, setLeadWriteCount] = useState(0)
  const [leadWriteSample, setLeadWriteSample] = useState<{
    readonly path: string
    readonly ownerName: string | undefined
    readonly scope: string
  } | undefined>(undefined)
  const [leadTaskCount, setLeadTaskCount] = useState(0)
  const [leadTaskSample, setLeadTaskSample] = useState<{
    readonly kind: 'claim' | 'complete'
    readonly taskId: string
  } | undefined>(undefined)
  const [delegationHint, setDelegationHint] = useState(false)

  useEffect(() => {
    if (preset !== 'team') {
      setHostMounted(undefined)
      return
    }
    let cancelled = false
    void probeHostTeam().then((value) => {
      if (!cancelled) setHostMounted(value)
    })
    return () => { cancelled = true }
  }, [preset, probeHostTeam])

  const rosterForAudit = useMemo(
    () => members.map(member => ({ id: member.id, name: member.label })),
    [members],
  )

  useEffect(() => {
    if (preset !== 'team') {
      setLeadWriteCount(0)
      setLeadWriteSample(undefined)
      setLeadTaskCount(0)
      setLeadTaskSample(undefined)
      setDelegationHint(false)
      return
    }
    let cancelled = false
    let generation = 0
    const pull = async (): Promise<void> => {
      const mine = ++generation
      try {
        const events = await loadLeadHistory(leadId)
        if (cancelled || mine !== generation) return
        const board = foldTeamBoard(events)
        const roster = board.members.length > 0 ? board.members : rosterForAudit
        const taskViolations = foldLeadTaskViolations(events, board.tasks, leadId)
        const writeViolations = foldLeadWriteViolations(events, board.tasks, leadId, roster)
        if (cancelled || mine !== generation) return
        setDelegationHint(
          board.members.some(member => member.phase === 'active') && leadDelegatesFullAccess(events),
        )
        if (taskViolations.length === 0) {
          setLeadTaskCount(0)
          setLeadTaskSample(undefined)
        } else {
          const [sample] = taskViolations
          if (sample !== undefined) {
            setLeadTaskCount(taskViolations.length)
            setLeadTaskSample({ kind: sample.kind, taskId: sample.taskId })
          }
        }
        if (writeViolations.length === 0) {
          setLeadWriteCount(0)
          setLeadWriteSample(undefined)
        } else {
          const [sample] = writeViolations
          if (sample !== undefined) {
            setLeadWriteCount(writeViolations.length)
            setLeadWriteSample({
              path: sample.relPath,
              ownerName: sample.ownerName,
              scope: sample.scope,
            })
          }
        }
      } catch {
        if (cancelled || mine !== generation) return
        setLeadWriteCount(0)
        setLeadWriteSample(undefined)
        setLeadTaskCount(0)
        setLeadTaskSample(undefined)
        setDelegationHint(false)
      }
    }
    void pull()
    if (!running) return () => { cancelled = true }
    const timer = window.setInterval(() => { void pull() }, POLL_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [leadId, loadLeadHistory, preset, rosterForAudit, running])

  if (preset !== 'team') return null

  if (hostMounted === false) {
    return (
      <div className={`${css.root} ${css.danger}`} role="status">
        {t('health.hostMissing')}
      </div>
    )
  }

  if (leadTaskCount > 0 && leadTaskSample !== undefined) {
    const key = leadTaskSample.kind === 'claim' ? 'health.leadClaim' : 'health.leadComplete'
    return (
      <div className={`${css.root} ${css.warn}`} role="status">
        {t(key, { count: leadTaskCount, taskId: leadTaskSample.taskId })}
      </div>
    )
  }

  if (leadWriteCount > 0 && leadWriteSample !== undefined) {
    return (
      <div className={`${css.root} ${css.warn}`} role="status">
        {t('health.leadWrite', {
          count: leadWriteCount,
          path: leadWriteSample.path,
          owner: leadWriteSample.ownerName ?? t('board.unassigned'),
          scope: leadWriteSample.scope,
        })}
      </div>
    )
  }

  if (!blank && !running && turnCount >= 1 && members.length === 0) {
    return (
      <div className={`${css.root} ${css.warn}`} role="status">
        {t('health.emptyTeam')}
      </div>
    )
  }

  if (!blank && members.length === 0 && (running || turnCount === 0)) {
    return (
      <div className={`${css.root} ${css.info}`} role="status">
        {t('health.awaitingSpawn')}
      </div>
    )
  }

  if (delegationHint && leadTaskCount === 0 && leadWriteCount === 0) {
    return (
      <div className={`${css.root} ${css.info}`} role="status">
        {t('health.delegationSandbox')}
      </div>
    )
  }

  return null
}
