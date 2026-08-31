/** Pure team-tab and merged-timeline helpers over session-list + conversation nodes. */

import {
  indexSubagentDescendants, toAssistantBlocks,
  type AssistantBlock, type ConversationNode, type PartialAssistant, type SessionId,
  type SessionListState, type SubagentAddress, type SubagentCatalogSnapshot,
} from '@deepseek-ai/dsh-client-runtime/client'

/** One clickable teammate in the bottom strip (Lead is separate). */
export interface TeamMemberTab {
  readonly id: SessionId
  readonly label: string
  readonly running: boolean
  readonly address?: SubagentAddress
}

/** One merged-timeline row from Lead or a teammate. */
export interface TeamFlowItem {
  readonly key: string
  readonly time: number
  readonly seq: number
  readonly agentId: SessionId
  readonly agentLabel: string
  readonly kind: 'user' | 'assistant'
  readonly text?: string
  readonly reasoning?: string
  readonly tools?: readonly string[]
  readonly running?: boolean
}

/** History-page event shape used to fold teammate transcripts. */
export interface HistoryLikeEvent {
  readonly type: string
  readonly seq: number
  readonly time: number
  readonly data: unknown
}

type CatalogChild = Extract<SubagentCatalogSnapshot['entries'][number], { kind: 'child' }>

/** Walk subagent parents until the ordinary Lead session. */
export function leadSessionId(list: SessionListState, sessionId: SessionId): SessionId {
  const seen = new Set<SessionId>()
  let cursor = sessionId
  while (!seen.has(cursor)) {
    seen.add(cursor)
    const summary = list.byId[cursor]
    if (summary?.origin !== 'subagent' || summary.parentId === undefined) break
    cursor = summary.parentId
  }
  return cursor
}

/** Direct healthy catalog children plus summary-backed teammates not yet in the catalog. */
export function teamMemberTabs(list: SessionListState, leadId: SessionId): readonly TeamMemberTab[] {
  const catalog = list.subagentsByParent[leadId]
  const children: CatalogChild[] = []
  for (const entry of catalog?.entries ?? []) {
    if (entry.kind === 'child') children.push(entry)
  }
  const seen = new Set<SessionId>()
  const tabs: TeamMemberTab[] = []
  for (const entry of children) {
    seen.add(entry.id)
    const summary = list.byId[entry.id]
    tabs.push({
      id: entry.id,
      label: entry.label ?? summary?.displayTitle ?? entry.id,
      running: entry.activity === 'running' || summary?.running === true,
      address: {
        parentSessionId: leadId,
        childSessionId: entry.id,
        mode: entry.mode,
      },
    })
  }
  for (const summary of Object.values(list.byId)) {
    if (summary.origin !== 'subagent' || summary.parentId !== leadId || seen.has(summary.id)) continue
    tabs.push({
      id: summary.id,
      label: summary.displayTitle,
      running: summary.running,
    })
  }
  return tabs
}

/** Whether the current session belongs to a Lead that already has teammates. */
export function teamStripVisible(list: SessionListState, sessionId: SessionId): boolean {
  const leadId = leadSessionId(list, sessionId)
  if (teamMemberTabs(list, leadId).length > 0) return true
  return (indexSubagentDescendants(list.byId).get(leadId)?.count ?? 0) > 0
}

/** Fold one session's finalized nodes (and optional streaming partial) into timeline rows. */
export function itemsFromNodes(
  agentId: SessionId,
  agentLabel: string,
  nodes: readonly ConversationNode[],
  partial?: PartialAssistant | null,
): TeamFlowItem[] {
  const items: TeamFlowItem[] = []
  for (const node of nodes) {
    const item = itemFromNode(agentId, agentLabel, node)
    if (item !== undefined) items.push(item)
  }
  if (partial !== undefined && partial !== null && partial.blocks.length > 0) {
    const folded = foldBlocks(partial.blocks)
    if (!folded.empty) {
      // Pin the live tip at the end of a merged team timeline so teammate
      // rows with newer wall times cannot bury an in-flight Lead reply.
      items.push({
        key: `${agentId}:partial`,
        time: Number.MAX_SAFE_INTEGER,
        seq: Number.MAX_SAFE_INTEGER,
        agentId,
        agentLabel,
        kind: 'assistant',
        running: true,
        ...folded.fields,
      })
    }
  }
  return items
}

/** Fold one history page into timeline rows (teammates the current window has not staged). */
export function itemsFromEvents(
  agentId: SessionId,
  agentLabel: string,
  events: readonly HistoryLikeEvent[],
): TeamFlowItem[] {
  const items: TeamFlowItem[] = []
  for (const event of events) {
    if (event.type === 'user/message') {
      const text = textContent(payloadRecord(event.data).content)
      if (text === '') continue
      items.push({
        key: `${agentId}:user:${event.seq}`,
        time: event.time,
        seq: event.seq,
        agentId,
        agentLabel,
        kind: 'user',
        text,
      })
      continue
    }
    if (event.type !== 'assistant/message') continue
    const record = payloadRecord(event.data)
    const message = payloadRecord(record.message)
    const folded = foldBlocks(toAssistantBlocks(asContentBlocks(message.content)))
    if (folded.empty) continue
    items.push({
      key: `${agentId}:assistant:${event.seq}`,
      time: event.time,
      seq: event.seq,
      agentId,
      agentLabel,
      kind: 'assistant',
      ...folded.fields,
    })
  }
  return items
}

/** Stable chronological merge: wall time, then per-agent seq, then agent id. */
export function mergeTeamItems(groups: readonly (readonly TeamFlowItem[])[]): TeamFlowItem[] {
  const merged = groups.flat()
  merged.sort((left, right) => {
    if (left.time !== right.time) return left.time - right.time
    if (left.agentId === right.agentId && left.seq !== right.seq) return left.seq - right.seq
    if (left.agentId !== right.agentId) return left.agentId < right.agentId ? -1 : 1
    return left.key < right.key ? -1 : 1
  })
  return merged
}

function itemFromNode(
  agentId: SessionId,
  agentLabel: string,
  node: ConversationNode,
): TeamFlowItem | undefined {
  if (node.kind === 'user' || node.kind === 'steering') {
    const text = textContent(node.content)
    if (text === '') return undefined
    return {
      key: `${agentId}:${node.kind}:${node.seq}`,
      time: node.time,
      seq: node.seq,
      agentId,
      agentLabel,
      kind: 'user',
      text,
    }
  }
  if (node.kind !== 'assistant') return undefined
  const folded = foldBlocks(node.blocks)
  if (folded.empty) return undefined
  return {
    key: `${agentId}:assistant:${node.seq}`,
    time: node.time,
    seq: node.seq,
    agentId,
    agentLabel,
    kind: 'assistant',
    ...folded.fields,
  }
}

function foldBlocks(blocks: readonly AssistantBlock[]): {
  empty: boolean
  fields: { text?: string; reasoning?: string; tools?: readonly string[] }
} {
  const texts: string[] = []
  const reasoning: string[] = []
  const tools: string[] = []
  for (const block of blocks) {
    if (block.kind === 'text' && block.text.trim() !== '') texts.push(block.text)
    else if (block.kind === 'reasoning' && block.text.trim() !== '') reasoning.push(block.text)
    else if (block.kind === 'tool-call') tools.push(block.name)
  }
  const fields = {
    ...texts.length > 0 ? { text: texts.join('\n') } : {},
    ...reasoning.length > 0 ? { reasoning: reasoning.join('\n') } : {},
    ...tools.length > 0 ? { tools } : {},
  }
  return { empty: texts.length === 0 && reasoning.length === 0 && tools.length === 0, fields }
}

function textContent(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (typeof block !== 'object' || block === null) continue
    const row = block as { type?: unknown; text?: unknown }
    if (row.type === 'text' && typeof row.text === 'string' && row.text.trim() !== '') {
      parts.push(row.text)
    }
  }
  return parts.join('')
}

function payloadRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
}

function asContentBlocks(value: unknown): Parameters<typeof toAssistantBlocks>[0] {
  return Array.isArray(value) ? value as Parameters<typeof toAssistantBlocks>[0] : []
}
