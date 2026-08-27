import { database } from './database';
import { ensureSchema, loadDashboard, syncUserCourses } from './courseflow';
import { createSyncState, type SyncLease } from './sync-state';
import { syncConnectedGoogleCalendar } from './google-calendar';
import type { ScrapedAssignment } from './scrapers';

export async function runSyncLease(lease: SyncLease, cache = new Map<string, Promise<ScrapedAssignment[]>>()) {
  const state = createSyncState(database());
  try {
    // Persist the pre-sync baseline before touching sources, so a retry can still
    // report changes committed by an interrupted earlier attempt.
    await loadDashboard(lease.userId);
    const data = await syncUserCourses(lease.userId, cache);
    const googleSync = await syncConnectedGoogleCalendar(lease.userId);
    await state.finish(lease, data, googleSync);
    return googleSync;
  } catch {
    await state.fail(lease);
    throw new Error('Sync was interrupted. Your saved assignments are retained.');
  }
}

export async function syncAccount(userId: string, automatic = false) {
  await ensureSchema();
  const state = createSyncState(database());
  await state.enqueue(userId, automatic);
  const lease = await state.claim(userId);
  let googleSync = 'not_run';
  if (lease) googleSync = await runSyncLease(lease);
  return { ...await loadDashboard(userId), googleSync };
}

export async function drainBackgroundSync() {
  await ensureSchema();
  const state = createSyncState(database());
  await state.enqueueAll();
  const cache = new Map<string, Promise<ScrapedAssignment[]>>();
  const stopStartingAt = Date.now() + 75_000;
  let completed = 0;
  let failed = 0;
  // Durable rows survive Vercel time limits. A killed invocation's lease expires,
  // and the next scheduled/manual trigger resumes the uncompleted accounts.
  while (Date.now() < stopStartingAt) {
    const lease = await state.claim();
    if (!lease) break;
    try { await runSyncLease(lease, cache); completed++; }
    catch { failed++; }
  }
  return { completed, failed, queued: await state.pendingCount() };
}
