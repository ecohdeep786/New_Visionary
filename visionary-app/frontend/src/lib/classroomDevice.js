export const classroomDevices = Object.freeze(['laptop', 'tablet', 'phone', 'desktop']);

export function classroomDevice(value) {
  return classroomDevices.includes(value) ? value : 'laptop';
}

/* The join sheet needs the device that is actually in the student's hands.
   Keep this deliberately small and deterministic so every entry point labels
   the same browser the same way. */
export function classroomDeviceKind() {
  if (typeof navigator === 'undefined') return 'laptop';
  const agent = navigator.userAgent || '';
  const tablet = /iPad|Tablet|PlayBook|Silk/i.test(agent) ||
    /Android/i.test(agent) && !/Mobile/i.test(agent);
  if (tablet) return 'tablet';
  if (/iPhone|iPod|Windows Phone|Android.*Mobile/i.test(agent)) return 'phone';
  if (/Macintosh|Windows|Linux|CrOS/i.test(agent)) return 'laptop';
  return 'desktop';
}

export function classroomDeviceName(device) {
  return { laptop: 'Laptop', tablet: 'Tablet', phone: 'Phone', desktop: 'Desktop' }[classroomDevice(device)];
}

/* A quiet, stable portrait tint. The hue is derived from the person's name so
   the same learner keeps the same colour across the invite sheet and roster. */
export function classroomAvatarHue(name) {
  let hash = 0;
  for (const character of String(name || '')) hash = (hash * 31 + character.codePointAt(0)) % 360;
  return hash;
}
