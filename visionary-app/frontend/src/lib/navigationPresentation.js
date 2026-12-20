/** Reduce the first set of choices for emerging readers without removing routes. */
export function navigationPathMatches(destination, pathname) {
  if (destination === '/dashboard/classes' && pathname.startsWith('/dashboard/class/')) return true;
  return pathname === destination || pathname.startsWith(`${destination}/`);
}

export function presentNavigation(role, tier, primary, secondary, pathname = '', mobileLimit = 5) {
  const simplified = role === 'student' && tier === 'foundational';
  const first = simplified ? primary.filter(item => ['home', 'learn', 'ask'].includes(item.key)) : primary;
  const more = [...primary.filter(item => !first.includes(item)), ...secondary];
  const mobile = first.slice(0, Math.max(2, Math.min(5, mobileLimit)));
  const mobileMoreActive = !mobile.some(item => navigationPathMatches(item.to, pathname)) && [...first, ...more].some(item => navigationPathMatches(item.to, pathname));
  const railMoreActive = more.some(item => navigationPathMatches(item.to, pathname));
  return {primary:first, secondary:more, mobile, mobileMoreActive, railMoreActive};
}
