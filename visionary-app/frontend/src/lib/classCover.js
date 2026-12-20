export const coverDesigns = {
  auto: 'Automatic', book: 'Book', physics: 'Atom', mathematics: 'Curves',
  biology: 'Leaves', language: 'Quill', chemistry: 'Flask', history: 'Globe',
};
export const coverTints = { auto: 'Original', blue: 'Blue', purple: 'Purple', green: 'Green', orange: 'Orange' };

export function coverImage(photo) {
  return typeof photo === 'string' && photo.length <= 16000 &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo) ? photo : '';
}

export function validClassCover(cover) {
  return cover != null && typeof cover.design === 'string' && Object.hasOwn(coverDesigns, cover.design)
    && typeof cover.tint === 'string' && Object.hasOwn(coverTints, cover.tint)
    && (cover.photo === undefined || Boolean(coverImage(cover.photo)))
    && Number.isSafeInteger(cover.revision) && cover.revision >= 0;
}
const hue = { book: 220, physics: 213, mathematics: 250, biology: 165, language: 353,
  reading: 353, chemistry: 189, history: 29, social: 29, civics: 29 };
const target = { blue: 213, purple: 270, green: 148, orange: 28 };
export function coverColor(design, tint) {
  if (!Object.hasOwn(target, tint)) return undefined;
  return { filter: 'hue-rotate(' + (target[tint] - (hue[design] ?? 220)) + 'deg)' };
}
