// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installRootInertSanity } from '../src/root-inert-sanity.ts'

const stops: Array<() => void> = []

beforeEach(() => {
  document.body.replaceChildren()
})

afterEach(() => {
  while (stops.length > 0) stops.pop()?.()
})

describe('installRootInertSanity', () => {
  it('clears stale root inert when no modal dialog remains', () => {
    const root = document.createElement('div')
    root.id = 'root'
    root.inert = true
    document.body.append(root)

    stops.push(installRootInertSanity())
    expect(readInert(root)).toBe(false)
  })

  it('keeps root inert while a modal dialog is present', () => {
    const root = document.createElement('div')
    root.id = 'root'
    writeInert(root, true)
    document.body.append(root)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    document.body.append(dialog)

    stops.push(installRootInertSanity())
    expect(readInert(root)).toBe(true)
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
