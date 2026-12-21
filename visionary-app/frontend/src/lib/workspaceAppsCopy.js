import { workspaceFilesCopy } from './workspaceFilesCopy.js';
import { workspaceAppsRows } from './workspaceAppsCopyData.js';

const dictionaries = { en: {}, hi: {}, bn: {} };
for (const row of workspaceAppsRows) {
  const [key, hi, bn] = row.split('|');
  if (!key) continue;
  dictionaries.en[key] = key;
  if (hi) dictionaries.hi[key] = hi;
  if (bn) dictionaries.bn[key] = bn;
}

export function workspaceAppsCopy(locale) {
  const language = typeof locale === 'string' ? locale.split('-')[0] : 'en';
  const selected = dictionaries[language] || dictionaries.en;
  const shared = workspaceFilesCopy(language);
  return (key, replacements = {}) => {
    let value;
    if (Object.prototype.hasOwnProperty.call(selected, key)) value = selected[key];
    else if (language === 'en') value = key;
    else {
      const sharedValue = shared(key);
      value = sharedValue !== key ? sharedValue : key;
    }
    return String(value).replace(/\{(\w+)\}/g, (match, name) => replacements[name] ?? match);
  };
}
