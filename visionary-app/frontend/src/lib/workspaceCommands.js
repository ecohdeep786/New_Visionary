/** Global commands yield to the control that currently owns keyboard input.
 * Reference basis: Apple HIG /keyboards — shortcuts complement, rather than
 * interrupt, interaction with the focused control. Principles only. */
function ownsKeyboard(node) {
  const state = node.getAttribute('data-state');
  if (state !== 'open' && node.getAttribute('aria-modal') !== 'true' && !node.hasAttribute('open')) return false;
  if (state === 'closed' || node.hidden || node.getAttribute('aria-hidden') === 'true' || node.hasAttribute('inert')) return false;
  const style = node.ownerDocument?.defaultView?.getComputedStyle?.(node);
  return !style || style.display !== 'none' && style.visibility !== 'hidden';
}

export function shouldOpenWorkspaceSearch(event, root = document) {
  if (event.isComposing || event.defaultPrevented || event.altKey || event.shiftKey) return false;
  if (!(event.ctrlKey || event.metaKey) || event.key?.toLowerCase() !== 'k') return false;
  // Force-mounted closed portals and visually hidden overlays no longer own the
  // shortcut. Only a visible, genuinely open keyboard surface suppresses it.
  return ![...root.querySelectorAll('dialog[open],[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')].some(ownsKeyboard);
}
