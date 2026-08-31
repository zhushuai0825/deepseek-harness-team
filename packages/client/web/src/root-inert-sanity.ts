/**
 * Clear a stale `#root[inert]` when no modal dialog remains in the document.
 * Onboarding modals portal to `document.body`; if their disposer is skipped
 * (HMR, crash, or a mismatched restore), the sidebar becomes unclickable.
 */
function rootIsInert(root: HTMLElement): boolean {
  if (root.hasAttribute('inert')) return true
  if (typeof root.inert === 'boolean') return root.inert
  return false
}

function clearRootInert(root: HTMLElement): void {
  root.removeAttribute('inert')
  if (typeof root.inert === 'boolean') root.inert = false
}

export function installRootInertSanity(): () => void {
  const reconcile = (): void => {
    if (typeof document === 'undefined') return
    const root = document.getElementById('root')
    if (root === null || !rootIsInert(root)) return
    if (document.body.querySelector('[role="dialog"][aria-modal="true"]') === null) {
      clearRootInert(root)
    }
  }
  const observer = new MutationObserver(reconcile)
  observer.observe(document.body, { childList: true, subtree: true })
  reconcile()
  return () => observer.disconnect()
}
