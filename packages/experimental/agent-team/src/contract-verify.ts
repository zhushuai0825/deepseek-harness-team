/** Parse interface-contract markdown and verify implementation write scopes. */

import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { TeamFoldState } from './fold.ts'
import type { TeamTaskSnapshot } from './types.ts'

const IMPLEMENTATION_SCOPE = /\.(?:html?|css|jsx?|tsx?)$/iu
const INTERFACE_DOC = /(?:^|\/)docs\/[^/]*-interface\.md$/iu

export interface ContractRequirements {
  readonly ids: readonly string[]
  readonly classes: readonly string[]
  readonly apis: readonly string[]
  readonly events: readonly string[]
  readonly storageKeys: readonly string[]
}

const API_FALSE_POSITIVES = new Set([
  'string', 'boolean', 'number', 'object', 'array', 'void', 'null', 'undefined',
  'Note', 'Promise', 'interface', 'type', 'const', 'return', 'function',
])

function addApiName(apis: Set<string>, raw: string | undefined): void {
  if (raw === undefined || raw.length < 2) return
  if (!/^[a-z][a-zA-Z0-9]*$/u.test(raw)) return
  if (API_FALSE_POSITIVES.has(raw)) return
  apis.add(raw)
}

function extractApiSection(markdown: string): string | undefined {
  const start = markdown.search(/##\s+2\.\s+API/iu)
  if (start < 0) return undefined
  const rest = markdown.slice(start)
  const next = rest.search(/\n##\s+(?!2\.)/u)
  return next >= 0 ? rest.slice(0, next) : rest
}

function extractStorageSection(markdown: string): string | undefined {
  const start = markdown.search(/##\s+4\.\s+(?:localStorage|持久化)/iu)
  if (start < 0) return undefined
  const rest = markdown.slice(start)
  const next = rest.search(/\n##\s/u)
  return next >= 0 ? rest.slice(0, next) : rest
}

function captureGroup(match: RegExpMatchArray, index = 1): string | undefined {
  const value = match[index]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** Extract selector/API/event/storage markers from an interface-contract markdown doc. */
export function extractContractRequirements(markdown: string): ContractRequirements {
  const ids = new Set<string>()
  const classes = new Set<string>()
  const apis = new Set<string>()
  const events = new Set<string>()
  const storageKeys = new Set<string>()

  for (const match of markdown.matchAll(/\bid="([a-z][a-z0-9_-]*)"/giu)) {
    const id = captureGroup(match)
    if (id !== undefined) ids.add(id)
  }
  for (const line of markdown.split('\n')) {
    if (!line.includes('|')) continue
    for (const match of line.matchAll(/#([a-z][a-z0-9_-]*)/giu)) {
      const id = captureGroup(match)
      if (id !== undefined) ids.add(id)
    }
    for (const match of line.matchAll(/\.([a-z][a-z0-9_-]+(?:__[a-z0-9_-]+)*)/giu)) {
      const className = captureGroup(match)
      if (className !== undefined) classes.add(className)
    }
  }
  for (const match of markdown.matchAll(/^#{3,4}\s+(?:\d+\.\d+\s+)?`([a-zA-Z][a-zA-Z0-9]*)/gmu)) {
    addApiName(apis, captureGroup(match))
  }
  const apiSection = extractApiSection(markdown)
  if (apiSection !== undefined) {
    for (const match of apiSection.matchAll(/`([a-z][a-zA-Z0-9]*)\([^`]*\)`/gu)) {
      addApiName(apis, captureGroup(match))
    }
    for (const match of apiSection.matchAll(/^\s*(?:[-*]|\d+\.)\s+`([a-z][a-zA-Z0-9]*)\(/gmu)) {
      addApiName(apis, captureGroup(match))
    }
  }
  for (const match of markdown.matchAll(/`([a-z][a-z0-9]*:[a-z][a-z0-9]*)`/giu)) {
    const event = captureGroup(match)
    if (event !== undefined) events.add(event)
  }
  for (const match of markdown.matchAll(/^\.([a-z][a-z0-9_-]+(?:__[a-z0-9_-]+)*)\s/mgu)) {
    const className = captureGroup(match)
    if (className !== undefined) classes.add(className)
  }
  const storageSection = extractStorageSection(markdown)
  if (storageSection !== undefined) {
    for (const match of storageSection.matchAll(/^([a-z][a-z0-9_]+)\s*$/gmu)) {
      const key = captureGroup(match)
      if (key !== undefined) storageKeys.add(key)
    }
    for (const match of storageSection.matchAll(/```[^\n]*\n([\s\S]*?)```/gu)) {
      const block = captureGroup(match)
      if (block === undefined) continue
      for (const line of block.split('\n')) {
        const trimmed = line.trim()
        if (/^[a-z][a-z0-9_]+$/u.test(trimmed)) storageKeys.add(trimmed)
      }
    }
    for (const match of storageSection.matchAll(/(?:key|Key|存储 Key)[^\n]*`([a-z][a-z0-9_]+)`/giu)) {
      const key = captureGroup(match)
      if (key !== undefined) storageKeys.add(key)
    }
    for (const match of storageSection.matchAll(/`([a-z][a-z0-9_]+)`/gu)) {
      const key = captureGroup(match)
      if (key !== undefined) storageKeys.add(key)
    }
  }

  return {
    ids: [...ids],
    classes: [...classes],
    apis: [...apis],
    events: [...events],
    storageKeys: [...storageKeys],
  }
}

function hasImplementationScopes(scopes: readonly string[]): boolean {
  return scopes.some(scope => IMPLEMENTATION_SCOPE.test(scope))
}

function isImplementationScope(scope: string): boolean {
  return IMPLEMENTATION_SCOPE.test(scope)
}

async function pathExists(cwd: string, relPath: string): Promise<boolean> {
  try {
    await stat(join(cwd, relPath))
    return true
  } catch {
    return false
  }
}

/**
 * Resolve the interface contract doc for one implementation task.
 * Prefers completed blockers' write scopes, then `docs/*-interface.md`.
 */
export async function resolveContractDocPath(
  cwd: string,
  state: TeamFoldState,
  task: TeamTaskSnapshot,
): Promise<string | undefined> {
  for (const blockerId of task.blockedBy) {
    const blocker = state.tasks.get(blockerId)
    if (blocker?.status !== 'completed') continue
    for (const scope of blocker.writeScopes) {
      if (!scope.includes('interface') || !scope.endsWith('.md')) continue
      if (await pathExists(cwd, scope)) return scope
    }
  }

  try {
    const docsDir = join(cwd, 'docs')
    const entries = await readdir(docsDir)
    for (const entry of entries) {
      if (!entry.endsWith('-interface.md')) continue
      const relPath = `docs/${entry}`
      if (await pathExists(cwd, relPath)) return relPath
    }
  } catch {
    /* docs/ may be absent */
  }
  return undefined
}

function markerPresent(content: string, kind: keyof ContractRequirements, marker: string): boolean {
  switch (kind) {
    case 'ids':
      return content.includes(`id="${marker}"`)
        || content.includes(`id='${marker}'`)
        || content.includes(`#${marker}`)
        || content.includes(`getElementById('${marker}')`)
        || content.includes(`getElementById("${marker}")`)
        || content.includes(`querySelector('#${marker}')`)
        || content.includes(`querySelector("#${marker}")`)
    case 'classes':
      return content.includes(marker)
    case 'apis':
      return new RegExp(`\\bfunction\\s+${marker}\\b`, 'u').test(content)
        || new RegExp(`\\b${marker}\\s*\\(`, 'u').test(content)
        || new RegExp(`${marker}\\s*:`, 'u').test(content)
        || new RegExp(`\\b${marker}\\b`, 'u').test(content)
    case 'events':
      return content.includes(marker)
    case 'storageKeys':
      return content.includes(marker)
    default:
      return false
  }
}

function missingMarkers(
  requirements: ContractRequirements,
  content: string,
): string[] {
  const missing: string[] = []
  const groups: [keyof ContractRequirements, readonly string[]][] = [
    ['ids', requirements.ids],
    ['classes', requirements.classes],
    ['apis', requirements.apis],
    ['events', requirements.events],
    ['storageKeys', requirements.storageKeys],
  ]
  for (const [kind, markers] of groups) {
    for (const marker of markers) {
      if (!markerPresent(content, kind, marker)) missing.push(`${kind}:${marker}`)
    }
  }
  return missing
}

/**
 * Verify implementation write scopes satisfy a resolved interface contract.
 * @param cwd - workspace root.
 * @param contractPath - workspace-relative contract markdown path.
 * @param implementationScopes - task write scopes to inspect.
 */
export async function assertContractInScopes(
  cwd: string,
  contractPath: string,
  implementationScopes: readonly string[],
): Promise<void> {
  if (!INTERFACE_DOC.test(contractPath) && !contractPath.includes('-interface')) {
    return
  }
  const contractText = await readFile(join(cwd, contractPath), 'utf8')
  const requirements = extractContractRequirements(contractText)
  const hasRequirements = requirements.ids.length > 0
    || requirements.classes.length > 0
    || requirements.apis.length > 0
    || requirements.events.length > 0
    || requirements.storageKeys.length > 0
  if (!hasRequirements) return

  const scopes = implementationScopes.filter(isImplementationScope)
  if (scopes.length === 0) return

  const chunks: string[] = []
  for (const scope of scopes) {
    chunks.push(await readFile(join(cwd, scope), 'utf8'))
  }
  const content = chunks.join('\n')
  const missing = missingMarkers(requirements, content)
  if (missing.length === 0) return

  const preview = missing.slice(0, 8).join(', ')
  const suffix = missing.length > 8 ? ` (+${missing.length - 8} more)` : ''
  throw new Error(
    `implementation does not match contract ${JSON.stringify(contractPath)}; missing ${preview}${suffix}`,
  )
}

/**
 * Resolve and verify contract markers before completing an implementation task.
 * Skips when no contract doc or no implementation scopes are present.
 */
export async function assertContractInImplementation(
  root: Agent,
  state: TeamFoldState,
  task: TeamTaskSnapshot,
): Promise<void> {
  if (!hasImplementationScopes(task.writeScopes)) return
  const cwd = root.session.header.cwd
  if (cwd === undefined) {
    throw new Error('cannot verify contract: session has no workspace cwd')
  }
  const contractPath = await resolveContractDocPath(cwd, state, task)
  if (contractPath === undefined) return
  await assertContractInScopes(cwd, contractPath, task.writeScopes)
}
