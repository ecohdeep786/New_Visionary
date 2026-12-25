import { useEffect, useRef } from 'react';

// Reveal the current item in an overflowing row without moving the page
// away from its anchor or interrupting a user's own horizontal scrolling.
export function useCurrentLink(key) {
  const row = useRef(null);
  useEffect(() => {
    const strip = row.current;
    const item = strip?.querySelector('[aria-current]');
    if (!item) return;
    function reveal() {
      const outer = strip.getBoundingClientRect();
      const link = item.getBoundingClientRect();
      if (link.left < outer.left || link.right > outer.right) {
        strip.scrollLeft += link.left - outer.left - (strip.clientWidth - link.width) / 2;
      }
    }
    reveal();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    observer.observe(item);
    return () => observer.disconnect();
  }, [key]);
  return row;
}
