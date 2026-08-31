/** leadDelegatesFullAccess: sandbox/mode fold for delegation hint. */
import { describe, expect, it } from 'vitest'
import { leadDelegatesFullAccess } from '../src/client/team-delegation-hint.ts'

describe('leadDelegatesFullAccess', () => {
  it('returns true when Lead history includes danger-full-access', () => {
    expect(leadDelegatesFullAccess([
      { type: 'sandbox/mode', data: { mode: 'danger-full-access' } },
    ])).toBe(true)
  })

  it('returns false for workspace-write or empty history', () => {
    expect(leadDelegatesFullAccess([
      { type: 'sandbox/mode', data: { mode: 'workspace-write' } },
    ])).toBe(false)
    expect(leadDelegatesFullAccess([])).toBe(false)
  })
})
