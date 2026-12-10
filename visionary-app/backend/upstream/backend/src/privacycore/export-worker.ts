import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';

export type ExportQueue = 'account' | 'organization';
export type ExportLane = {
  queue: ExportQueue;
  check?: () => Promise<void>;
  processOne: () => Promise<boolean>;
};

const pollFreshnessMs = 3 * 60_000;

function pollReference(db: Firestore, queue: ExportQueue) {
  return db.collection('visionary_operational_checks').doc('export-worker-v1-' + queue);
}

export async function recordExportPoll(db: Firestore, queue: ExportQueue) {
  await pollReference(db, queue).set({ version: 1, checkedAt: FieldValue.serverTimestamp() });
}

export async function verifyExportWorkerHealth(db: Firestore, queues: readonly ExportQueue[]) {
  const observations = await db.getAll(...queues.map(queue => pollReference(db, queue)));
  for (const snapshot of observations) {
    const poll = snapshot.data();
    if (poll?.version !== 1 || !(poll.checkedAt instanceof Timestamp)) throw Error('Export worker polling is unavailable.');
    const age = snapshot.readTime.toMillis() - poll.checkedAt.toMillis();
    if (age < 0 || age >= pollFreshnessMs) throw Error('Export worker polling is unavailable.');
  }
}

export function runExportQueues(lanes: readonly ExportLane[], recordPoll: (queue: ExportQueue) => Promise<void>) {
  let remaining = 8;
  const deadline = performance.now() + 45_000;
  // Reserve a slot before awaiting I/O so both enabled queues can make progress.
  return Promise.all(lanes.map(async lane => {
    let processed = 0;
    let polled = false;
    try {
      while (remaining > 0 && performance.now() < deadline) {
        remaining--;
        if (!polled) await lane.check?.();
        const hasWork = await lane.processOne();
        polled = true;
        if (!hasWork) {
          remaining++;
          break;
        }
        processed++;
      }
      if (polled) await recordPoll(lane.queue);
      return { queue: lane.queue, processed, failed: false };
    } catch {
      return { queue: lane.queue, processed, failed: true };
    }
  }));
}
