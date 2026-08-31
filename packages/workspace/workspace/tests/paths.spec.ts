/** Path canonicalization helpers. */
import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { realpathNormalize, trimTrailingPathWhitespace } from '../src/paths.ts'

const roots: string[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

describe('trimTrailingPathWhitespace', () => {
  it('drops trailing spaces without touching interior path segments', () => {
    expect(trimTrailingPathWhitespace('/tmp/ceshi ')).toBe('/tmp/ceshi')
    expect(trimTrailingPathWhitespace('/tmp/my project/name ')).toBe('/tmp/my project/name')
    expect(trimTrailingPathWhitespace('/tmp/ok')).toBe('/tmp/ok')
  })
})

describe('realpathNormalize', () => {
  it('canonicalizes paths after trimming trailing whitespace', async () => {
    const parent = await mkdtemp(join(tmpdir(), 'dsh-paths-'))
    roots.push(parent)
    const dir = join(parent, 'ceshi')
    await mkdir(dir)
    const canonical = await realpathNormalize(`${dir} `)
    expect(canonical).toBe(await realpath(dir))
  })
})
