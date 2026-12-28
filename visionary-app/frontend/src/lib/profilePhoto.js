/* A profile photo is a small, self-contained square image. The account stores a
 * bounded data URL so the same photo can follow a person into classrooms
 * without a public bucket, signed URL or second fetch. The canvas work happens
 * once, locally, before anything is sent. */

export const profilePhotoLimit = 16000;
export const profilePhotoPattern = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

const acceptedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const maximumSourceBytes = 25 * 1024 * 1024;
// Highest fidelity first; each fallback stays inside the server's byte ceiling.
const sizes = [256, 224, 192, 160];
const qualities = [0.82, 0.7, 0.58, 0.46];

export function validProfilePhoto(value) {
  return typeof value === 'string' && value.length <= profilePhotoLimit && profilePhotoPattern.test(value) ? value : '';
}

export const profileInitials = name =>
  (name || '').match(/[\p{L}\p{N}]+/gu)?.slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';

function photoError(code) {
  return Object.assign(new Error('Profile photo could not be prepared.'), { code });
}

export async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { image: bitmap, close: () => bitmap.close?.() };
    } catch { /* Older engines fall back to an <img> decode below. */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return { image, close: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function squareDataUrl(image, size, quality) {
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;
  if (!width || !height) throw photoError('photo/failed');
  const edge = Math.min(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw photoError('photo/failed');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  // Transparent PNGs read better on a surface than on black.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  context.drawImage(image, (width - edge) / 2, (height - edge) / 2, edge, edge, 0, 0, size, size);
  const webp = canvas.toDataURL('image/webp', quality);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', quality);
}

export async function readProfilePhoto(file) {
  if (!file || !acceptedTypes.has(file.type)) throw photoError('photo/type');
  if (file.size > maximumSourceBytes) throw photoError('photo/size');
  let decoded;
  try {
    decoded = await decodeImage(file);
  } catch {
    throw photoError('photo/failed');
  }
  try {
    for (const size of sizes) {
      for (const quality of qualities) {
        const photo = squareDataUrl(decoded.image, size, quality);
        if (photo.length <= profilePhotoLimit && profilePhotoPattern.test(photo)) return photo;
      }
    }
  } finally {
    decoded.close();
  }
  throw photoError('photo/failed');
}
