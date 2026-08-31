/** Reference-counted `#root` inert for onboarding modals portaled outside the app tree. */

let depth = 0
let externalInert = false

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

/**
 * Mark the application root inert while an onboarding modal owns focus.
 * @returns disposer that restores the pre-acquire inert state when the last holder releases.
 */
export function acquireRootInert(): () => void {
  const root = document.getElementById('root')
  if (root === null) return () => {}
  if (depth === 0) {
    externalInert = readInert(root)
    writeInert(root, true)
  }
  depth += 1
  return () => {
    depth = Math.max(0, depth - 1)
    const current = document.getElementById('root')
    if (current === null || depth > 0) return
    writeInert(current, externalInert)
  }
}

/** Whether any onboarding modal currently holds the root inert lock. */
export function rootInertDepth(): number {
  return depth
}
