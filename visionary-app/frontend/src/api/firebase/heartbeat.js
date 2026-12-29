export const appName = 'visionary-auth';

// Earlier SDKs wrote one telemetry entry per named app and Firebase app ID.
// Never enumerate records, clear a store or delete another app's database.
export async function retireHeartbeat(appId, storage) {
  if (!appId) return;
  const name = 'firebase-heartbeat-database';
  const store = 'firebase-heartbeat-store';
  try {
    const factory = storage ?? globalThis.indexedDB;
    if (!factory) return;
    if (factory.databases && !(await factory.databases()).some(db => db.name === name)) return;
    await new Promise(resolve => {
      const request = factory.open(name);
      // An absent database or a race with deletion must not create a new one.
      request.onupgradeneeded = () => request.transaction.abort();
      request.onerror = request.onblocked = () => resolve();
      request.onsuccess = () => {
        const db = request.result;
        try {
          if (db.version !== 1 || !db.objectStoreNames.contains(store)) return resolve();
          const tx = db.transaction(store, 'readwrite');
          tx.oncomplete = tx.onabort = () => resolve();
          tx.objectStore(store).delete(appName + '!' + appId);
        } catch {
          resolve();
        } finally {
          db.close();
        }
      };
    });
  } catch {
    // Browsers can deny even the property lookup. Retry on a later visit.
  }
}
