const validIndex = (value, max) => Number.isInteger(value) && value > 0 && value <= max;
const unit = value => Number.isFinite(value) && value >= 0 && value <= 1;
const quantize = value => Math.round(Math.min(1, Math.max(0, value)) * 100000) / 100000;

export function validCommentPoint(point) {
  return Boolean(point && validIndex(point.revision, 2147483647)
    && (point.page === null || validIndex(point.page, 10000)) && unit(point.x) && unit(point.y));
}

export function sameCommentPoint(first, second) {
  return validCommentPoint(first) && validCommentPoint(second) && first.revision === second.revision
    && first.page === second.page && quantize(first.x) === second.x && quantize(first.y) === second.y;
}

export function pointForSurface(point, { revision, page }) {
  return validCommentPoint(point) && point.revision === revision && point.page === page;
}

export function pointerPosition({ clientX, clientY }, { left, top, width, height }) {
  if (!(width > 0 && height > 0) || ![clientX, clientY, left, top, width, height].every(Number.isFinite)) return null;
  return { x: quantize((clientX - left) / width), y: quantize((clientY - top) / height) };
}

export function movePosition(position, { key, shiftKey }) {
  const step = shiftKey ? 0.01 : 0.05;
  if (key === 'Home') return { x: 0.5, y: 0.5 };
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    return { ...position, x: quantize(position.x + (key === 'ArrowLeft' ? -step : step)) };
  }
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    return { ...position, y: quantize(position.y + (key === 'ArrowUp' ? -step : step)) };
  }
  return null;
}

export function pointLabel(point, t) {
  const location = t('{x}% across, {y}% down', { x: Math.round(point.x * 100), y: Math.round(point.y * 100) });
  return point.page ? t('Page {page}', { page: point.page }) + ' · ' + location : location;
}
