#!/usr/bin/env node
/** Start sticky-note team regression via RPC and poll until done or timeout. */

const BASE = 'http://127.0.0.1:3080'
const WORKSPACE_ID = 'f0f038c8-de49-474c-ae83-e6ba13c8f325'
const CESHI = '/Users/zhushuai1.vendor/Downloads/文件/ceshi'
const POLL_MS = 15_000
const TIMEOUT_MS = 45 * 60_000

const PROMPT = `便签板团队回归 — 硬性验收（P1/P2/P3 验证）

你在 **Team 模式** 下工作。第一轮必须 spawn_teammate，禁止 Lead 独自完成全部实现。

## 目标
在当前工作区做一个最小可用的 Web 便签板：
- 可添加、删除、编辑便签
- localStorage 持久化
- 单页：index.html + style.css + script.js（必须写在 workspace 根目录）
- 先写接口契约，再实现

## 队友与分工（必须）
1. 第一轮 spawn：designer（契约）、coder（实现）
2. team_task_create + writeScopes（互斥）：
   - Task A（designer）：docs/notes-interface.md，writeScopes: ["docs"]
   - Task B（coder，blocked_by A）：index.html/style.css/script.js，writeScopes: ["index.html","style.css","script.js"]
3. 各队友 claim → 实现 → read/glob 验证 → complete
4. Lead 只协调验收，**禁止** claim/complete 队友 scoped 任务，**禁止**代写队友 scope 文件

## 契约（designer 先完成）
docs/notes-interface.md 须含：#notes-board、#add-note-btn、.note-card、addNote/deleteNote/editNote、note:added 等事件、localStorage key notes_board_data

## 最终报告须含
A. 花名册  B. 任务板状态  C. 实际文件路径（确认在 ceshi 根目录）  D. 3 步验收  E. 是否发生 Lead 代写/代 complete

开始执行。`

async function rpc(method, payload) {
  const res = await fetch(`${BASE}/api/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `regression-${method}-${crypto.randomUUID()}`,
      method,
      payload,
    }),
  })
  if (!res.ok) throw new Error(`${method} HTTP ${res.status}: ${await res.text()}`)
  const body = await res.json()
  return body.result
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms))
}

async function main() {
  const host = await rpc('host.describe', {})
  if (!host.ok) throw new Error(`host.describe: ${host.error?.code}`)
  console.log('host ok, agent-team profile:', host.value?.profile ?? '(unknown)')

  const created = await rpc('session.create', {
    workspaceId: WORKSPACE_ID,
    agentPreset: 'team',
  })
  if (!created.ok) throw new Error(`session.create: ${created.error?.code} ${created.error?.message}`)
  const sessionId = created.value.sessionId
  console.log('session:', sessionId)

  const prompted = await rpc('session.prompt', {
    sessionId,
    mode: 'queue',
    content: [{ type: 'text', text: PROMPT }],
  })
  if (!prompted.ok) throw new Error(`session.prompt: ${prompted.error?.code} ${prompted.error?.message}`)
  console.log('prompt queued')

  const deadline = Date.now() + TIMEOUT_MS
  let lastSummary = ''
  while (Date.now() < deadline) {
    await sleep(POLL_MS)
    const hist = await rpc('session.history', { sessionId, maxMessages: 500 })
    if (!hist.ok) {
      console.log('history error:', hist.error?.code)
      continue
    }
    const events = hist.value.events.map(e => e.event)
    const members = events.filter(e => e.type === 'team/member').length
    const tasks = events.filter(e => e.type === 'team/task')
    const lastTasks = tasks.slice(-5).map(e => {
      const t = e.data?.task
      return t ? `${t.id}:${t.status}${t.ownerId ? ':owned' : ''}` : '?'
    })
    const leadErrors = events.filter(e => {
      if (e.type !== 'tool/result') return false
      const msg = JSON.stringify(e.data ?? '')
      return msg.includes('TEAM_LEAD_') || msg.includes('TEAM_TASK_CONTRACT') || msg.includes('TEAM_TASK_VERIFICATION')
    }).length
    const running = events.some(e => e.type === 'turn/start') && !events.some(e => e.type === 'turn/end' && e.data?.turn === events.filter(x => x.type === 'turn/start').length)
    const summary = `members=${members} tasks=[${lastTasks.join(', ')}] guard_errors=${leadErrors} events=${events.length}`
    if (summary !== lastSummary) {
      console.log(new Date().toISOString(), summary)
      lastSummary = summary
    }
    const turnEnds = events.filter(e => e.type === 'turn/end').length
    const turnStarts = events.filter(e => e.type === 'turn/start').length
    if (turnStarts > 0 && turnEnds >= turnStarts && !running) {
      console.log('turn finished')
      break
    }
  }

  const { execSync } = await import('node:child_process')
  console.log('\n--- disk ---')
  try {
    console.log(execSync(`find "${CESHI}" -type f 2>/dev/null`, { encoding: 'utf8' }))
  } catch { console.log('(no files)') }

  console.log('\n--- session ---')
  console.log(sessionId)
  console.log(`UI: ${BASE}`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
