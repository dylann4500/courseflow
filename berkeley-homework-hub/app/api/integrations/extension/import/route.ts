import { database } from '../../../../../lib/database';
import { syncAccount } from '../../../../../lib/background-sync';
import { ensureSchema, loadDashboard } from '../../../../../lib/courseflow';
import { createExtensionService, ExtensionImportError } from '../../../../../lib/extension-store';
import { syncConnectedGoogleCalendar } from '../../../../../lib/google-calendar';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
};
const response = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });

async function body(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json') || !request.body) throw new ExtensionImportError('Send a JSON assignment import.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 256 * 1024) throw new ExtensionImportError('The assignment import is too large.');
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof ExtensionImportError) throw error;
    throw new ExtensionImportError('The extension sent invalid JSON.');
  } finally { await reader.cancel(); }
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors });
}

export async function GET(request: Request) {
  try {
    const authorization = request.headers.get('authorization');
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
    await createExtensionService(database()).authenticate(token);
    return response({ connected: true });
  } catch (error) {
    return response({ error: error instanceof ExtensionImportError ? error.message : 'Courseflow could not verify this extension connection.' }, 401);
  }
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get('authorization');
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
    await ensureSchema();
    const service = createExtensionService(database());
    const userId = await service.authenticate(token);
    // Keep the previous observation intact so Courseflow can report deadline changes.
    await loadDashboard(userId);
    const result = await service.importCourse(userId, await body(request));
    let synced = await syncAccount(userId);
    if (synced.googleSync === 'not_run') {
      const googleSync = await syncConnectedGoogleCalendar(userId);
      synced = { ...await loadDashboard(userId), googleSync };
    }
    return response({ ...result, googleSync: synced.googleSync, assignments: synced.assignments.length, updates: synced.updates });
  } catch (error) {
    if (error instanceof ExtensionImportError) return response({ error: error.message }, 400);
    return response({ error: 'Courseflow could not finish this import. Your previous assignments were retained.' }, 503);
  }
}
