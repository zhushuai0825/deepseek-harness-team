// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { acquireRootInert, rootInertDepth } from '../src/client/root-inert.ts'

beforeEach(() => {
  document.body.replaceChildren()
})

afterEach(() => {
  const root = document.getElementById('root')
  if (root !== null) writeInert(root, false)
})

describe('acquireRootInert', () => {
  it('reference-counts inert and restores the previous value', () => {
    const root = document.createElement('div')
    root.id = 'root'
    writeInert(root, true)
    document.body.append(root)

    const release = acquireRootInert()
    expect(readInert(root)).toBe(true)
    expect(rootInertDepth()).toBe(1)

    release()
    expect(readInert(root)).toBe(true)
    expect(rootInertDepth()).toBe(0)
  })

  it('clears inert when the last holder releases a lock it opened', () => {
    const root = document.createElement('div')
    root.id = 'root'
    document.body.append(root)

    const release = acquireRootInert()
    expect(readInert(root)).toBe(true)
    release()
    expect(readInert(root)).toBe(false)
  })
})

function readInert(root: HTMLElement): boolean {
  if (root.hasAttribute('inert')) return true
  if (typeof root.inert === 'boolean') return root.inert
  return false
}

function writeInert(root: HTMLElement, value: boolean): void {
  if (value) {
    root.setAttribute('inert', '')
    if (typeof root.inert === 'boolean') root.inert = true
    return
  }
  root.removeAttribute('inert')
  if (typeof root.inert === 'boolean') root.inert = false
}
