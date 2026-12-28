import { createHash } from 'node:crypto';

// A new grant gets a new ID. The PostgreSQL row version detects updates even
// if a role changes back before a pending confirmation reaches the server.
export function membershipRevision(id: string, rowVersion: string, updatedAt: Date, role: string) {
  return createHash('sha256').update(JSON.stringify([id, rowVersion, updatedAt.toISOString(), role])).digest('hex');
}
