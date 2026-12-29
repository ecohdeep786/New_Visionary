// Validate the wire type before matching. RegExp.test alone would also
// accept a one-item array containing a matching identifier or digest.
export const projectId = value => typeof value === 'string' && /^prj_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
export const fileId = value => typeof value === 'string' && /^file_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
export const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
export const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const time = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
export const range = (value, min = 0, max = 2147483647) => Number.isSafeInteger(value) && value >= min && value <= max;
