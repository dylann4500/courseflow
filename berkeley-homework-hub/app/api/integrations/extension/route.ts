import { getChatGPTUser } from '../../../chatgpt-auth';
import { database } from '../../../../lib/database';
import { createExtensionService, ExtensionImportError } from '../../../../lib/extension-store';
import { ensureSchema } from '../../../../lib/courseflow';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const response = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
const service = () => createExtensionService(database());

function sameOrigin(request: Request) {
  return request.headers.get('origin') === new URL(request.url).origin && request.headers.get('sec-fetch-site') !== 'cross-site';
}

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return response({ error: 'Sign in to manage the Courseflow extension.' }, 401);
  try { await ensureSchema(); return response(await service().status(user.userId)); }
  catch { return response({ error: 'Extension connections could not be loaded.' }, 503); }
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return response({ error: 'Sign in to connect the Courseflow extension.' }, 401);
  if (!sameOrigin(request)) return response({ error: 'Open Courseflow directly to create an extension connection.' }, 403);
  try {
    const value = await request.json() as { label?: unknown };
    if (!value || typeof value !== 'object' || Array.isArray(value) || (value.label !== undefined && typeof value.label !== 'string')) throw new ExtensionImportError('Enter a device name.');
    await ensureSchema();
    return response(await service().createToken(user.userId, value.label));
  } catch (error) {
    return response({ error: error instanceof ExtensionImportError ? error.message : 'The extension connection could not be created.' }, error instanceof ExtensionImportError ? 400 : 503);
  }
}

export async function DELETE(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return response({ error: 'Sign in to manage the Courseflow extension.' }, 401);
  if (!sameOrigin(request)) return response({ error: 'Open Courseflow directly to revoke an extension connection.' }, 403);
  try {
    const value = await request.json() as { id?: unknown };
    await service().revoke(user.userId, typeof value?.id === 'string' ? value.id : '');
    return response(await service().status(user.userId));
  } catch (error) {
    return response({ error: error instanceof ExtensionImportError ? error.message : 'The extension connection could not be revoked.' }, error instanceof ExtensionImportError ? 400 : 503);
  }
}
