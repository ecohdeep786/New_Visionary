import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function webRealmDigest(env) {
  const fields = ['API_KEY', 'APP_ID', 'AUTH_DOMAIN', 'MESSAGING_SENDER_ID', 'PROJECT_ID', 'STORAGE_BUCKET'];
  const values = fields.map(field => {
    const value = env['VITE_FIREBASE_' + field];
    if (typeof value !== 'string' || !value.trim()) throw Error('Missing Firebase web build field: ' + field);
    return value;
  });
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(webRealmDigest(process.env));
}
