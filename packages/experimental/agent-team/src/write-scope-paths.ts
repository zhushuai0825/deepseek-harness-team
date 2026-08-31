/** Workspace-relative write-scope path helpers shared by task views and guards. */

import { stat } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { writeScope } from './validation.ts'

/** Trailing whitespace must not distinguish tool paths (mirrors workspace path canon). */
const TRAILING_PATH_WHITESPACE = /[ \t\u00a0]+$/u

/** Rewrite absolute-as-relative tool paths before workspace-relative normalization. */
function normalizeModelFilePath(cwd: string, rawPath: string): string {
  const trimmed = rawPath.trim().replace(TRAILING_PATH_WHITESPACE, '')
  if (trimmed.length === 0 || trimmed.startsWith('/') || /^[A-Za-z]:(?:\/|\\)/u.test(trimmed)) {
    return trimmed
  }
  const asRootAbsolute = resolve(`/${trimmed.replaceAll('\\', '/')}`)
  const rel = relative(resolve(cwd), asRootAbsolute)
  if (rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)) {
    return rel.replaceAll('\\', '/')
  }
  return trimmed
}

function scopeLooksLikeFile(scope: string): boolean {
  return basename(scope).includes('.')
}

/** Whether two normalized workspace-relative prefixes overlap. */
export function scopesOverlap(left: string, right: string): boolean {
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`)
}

/**
 * Normalize one absolute or workspace-relative path to a workspace-relative
 * prefix without a leading `./`.
 * @param cwd - session workspace root.
 * @param rawPath - tool-authored path.
 * @returns normalized relative path, or undefined when outside the workspace.
 */
export function workspaceRelativePath(cwd: string, rawPath: string): string | undefined {
  const normalized = normalizeModelFilePath(cwd, rawPath)
  const absolute = normalized.startsWith('/') ? resolve(normalized) : resolve(cwd, normalized)
  const rel = relative(cwd, absolute).replaceAll('\\', '/')
  if (rel === '' || rel === '.') return ''
  if (rel.startsWith('..') || rel.includes('/..')) return undefined
  try {
    return writeScope(rel)
  } catch {
    return undefined
  }
}

/**
 * Whether a workspace-relative path falls under one advisory write scope.
 * @param relPath - normalized workspace-relative path.
 * @param scope - normalized write scope prefix.
 */
export function pathMatchesWriteScope(relPath: string, scope: string): boolean {
  return scopesOverlap(relPath, scope)
}

/**
 * Verify every write scope exists under the Lead workspace before completion.
 * @param root - Team Lead agent whose header supplies cwd.
 * @param scopes - normalized workspace-relative prefixes.
 */
export async function assertWriteScopesOnDisk(root: Agent, scopes: readonly string[]): Promise<void> {
  if (scopes.length === 0) return
  const cwd = root.session.header.cwd
  if (cwd === undefined) {
    throw new Error('cannot verify write scopes: session has no workspace cwd')
  }
  for (const scope of scopes) {
    const target = join(cwd, scope)
    try {
      const info = await stat(target)
      if (scopeLooksLikeFile(scope) && !info.isFile()) {
        throw new Error(
          `write scope ${JSON.stringify(scope)} is not a file at ${JSON.stringify(target)}`,
        )
      }
    } catch (error: unknown) {
      if (error instanceof Error && error.message.startsWith('write scope')) throw error
      throw new Error(
        `write scope ${JSON.stringify(scope)} not found at ${JSON.stringify(target)}`,
      )
    }
  }
}
