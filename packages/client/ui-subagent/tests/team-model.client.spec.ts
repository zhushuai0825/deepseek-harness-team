import { describe, expect, it } from 'vitest'
import type {
  ConversationNode, SessionId, SessionListState, SessionSummary,
} from '@deepseek-ai/dsh-client-runtime/client'
import {
  itemsFromEvents, itemsFromNodes, leadSessionId, mergeTeamItems, teamMemberTabs,
  teamStripVisible,
} from '../src/client/team-model.ts'

const LEAD = 'lead' as SessionId
const DESIGNER = 'designer' as SessionId
const CODER = 'coder' as SessionId
const CHILD = 'nested' as SessionId

function summary(partial: Partial<SessionSummary> & { id: SessionId }): SessionSummary {
  return {
    displayTitle: partial.id,
    running: false,
    blank: false,
    updatedAt: 0,
    ...partial,
  } as SessionSummary
}

function list(over: Partial<SessionListState> & { byId: SessionListState['byId'] }): SessionListState {
  return {
    ids: Object.keys(over.byId) as SessionId[],
    current: LEAD,
    phase: 'ready',
    subagentsByParent: {},
    jobsBySession: {},
    currentAddress: undefined,
    ...over,
  } as SessionListState
}

describe('team-model', () => {
  it('walks subagent parents to the Lead session', () => {
    const state = list({
      byId: {
        [LEAD]: summary({ id: LEAD, displayTitle: '佩奇' }),
        [DESIGNER]: summary({
          id: DESIGNER, displayTitle: 'designer', origin: 'subagent', parentId: LEAD,
        }),
        [CHILD]: summary({
          id: CHILD, displayTitle: 'nested', origin: 'subagent', parentId: DESIGNER,
        }),
      },
    })
    expect(leadSessionId(state, CHILD)).toBe(LEAD)
    expect(leadSessionId(state, LEAD)).toBe(LEAD)
  })

  it('lists catalog children and summary-backed teammates', () => {
    const state = list({
      byId: {
        [LEAD]: summary({ id: LEAD }),
        [CODER]: summary({
          id: CODER, displayTitle: 'coder', origin: 'subagent', parentId: LEAD, running: true,
        }),
      },
      subagentsByParent: {
        [LEAD]: {
          parentAvailable: true,
          state: 'ready',
          error: null,
          entries: [{
            kind: 'child',
            id: DESIGNER,
            mode: 'continuable',
            label: 'designer',
            activity: 'running',
            hasChildren: false,
          }],
        },
      },
    })
    expect(teamMemberTabs(state, LEAD)).toEqual([
      {
        id: DESIGNER,
        label: 'designer',
        running: true,
        address: { parentSessionId: LEAD, childSessionId: DESIGNER, mode: 'continuable' },
      },
      { id: CODER, label: 'coder', running: true },
    ])
    expect(teamStripVisible(state, LEAD)).toBe(true)
  })

  it('merges Lead and teammate rows by wall time', () => {
    const leadNodes: ConversationNode[] = [
      {
        kind: 'user',
        seq: 1,
        time: 100,
        content: [{ type: 'text', text: '做网页' }],
        source: {},
      },
      {
        kind: 'steering',
        seq: 4,
        time: 400,
        messageId: 'm1' as never,
        content: [{ type: 'text', text: '继续' }],
        source: {},
      },
      {
        kind: 'user',
        seq: 0,
        time: 10,
        content: [],
        source: {},
      },
      {
        kind: 'assistant',
        seq: 2,
        time: 300,
        turn: 1,
        step: 1,
        blocks: [
          { kind: 'reasoning', text: '先设计' },
          { kind: 'tool-call', callId: 'c1', name: 'wait_agent', argsRaw: '{}' },
        ],
      },
      {
        kind: 'assistant',
        seq: 3,
        time: 350,
        turn: 1,
        step: 2,
        blocks: [{ kind: 'text', text: '   ' }],
      },
      {
        kind: 'turn-error',
        seq: 5,
        time: 500,
        turn: 1,
        step: 1,
        message: 'boom',
      },
    ]
    const childEvents = [
      { type: 'tool/call', seq: 0, time: 150, data: {} },
      {
        type: 'user/message',
        seq: 2,
        time: 180,
        data: { content: 'not-blocks' },
      },
      {
        type: 'user/message',
        seq: 3,
        time: 190,
        data: { content: [{ type: 'text', text: '任务' }] },
      },
      {
        type: 'assistant/message',
        seq: 1,
        time: 200,
        data: {
          message: { content: [{ type: 'reasoning', text: '配色' }, { type: 'text', text: '草稿' }] },
        },
      },
      {
        type: 'assistant/message',
        seq: 4,
        time: 210,
        data: { message: { content: [] } },
      },
    ]
    const merged = mergeTeamItems([
      itemsFromNodes(LEAD, 'Lead', leadNodes, {
        turn: 1,
        step: 3,
        blocks: [{ kind: 'text', text: '还在写' }],
      }),
      itemsFromEvents(DESIGNER, 'designer', childEvents),
    ])
    expect(merged.map(item => `${item.agentLabel}:${item.kind}:${item.text ?? item.reasoning ?? item.tools?.join(',') ?? ''}`)).toEqual([
      'Lead:user:做网页',
      'designer:user:任务',
      'designer:assistant:草稿',
      'Lead:assistant:先设计',
      'Lead:user:继续',
      'Lead:assistant:还在写',
    ])
    expect(merged.find(item => item.tools)?.tools).toEqual(['wait_agent'])
    expect(merged.at(-1)?.running).toBe(true)
  })

  it('treats a parent cycle as the Lead and hides empty teams', () => {
    const a = 'a' as SessionId
    const b = 'b' as SessionId
    const cyclic = list({
      byId: {
        [a]: summary({ id: a, origin: 'subagent', parentId: b }),
        [b]: summary({ id: b, origin: 'subagent', parentId: a }),
      },
    })
    expect(leadSessionId(cyclic, a)).toBe(a)
    expect(teamStripVisible(list({
      byId: { [LEAD]: summary({ id: LEAD }) },
    }), LEAD)).toBe(false)
  })
})
