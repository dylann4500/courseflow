import { BcoursesError } from './bcourses-feed.ts';

export function checkBcoursesOrigin(request: Request) {
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin || request.headers.get('sec-fetch-site') === 'cross-site') throw new BcoursesError('Open Courseflow directly to manage your bCourses connection.');
}

export async function readBcoursesRequest(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json') || !request.body) throw new BcoursesError('Send valid connection details.');
  const reader = request.body.getReader();
  let size = 0;
  let text = '';
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 8192) throw new Error();
      text += decoder.decode(chunk.value, { stream: true });
    }
    const value = JSON.parse(text + decoder.decode());
    if (!value || typeof value !== 'object' || Array.isArray(value) || !['preview', 'save', 'sync'].includes(value.action)
      || (value.feedUrl !== undefined && (typeof value.feedUrl !== 'string' || !value.feedUrl.trim()))) throw new Error();
    return value as { action: 'preview' | 'save' | 'sync'; feedUrl?: string; courseKeys?: string[]; replaceCourseKeys?: string[] };
  } catch { throw new BcoursesError('Invalid bCourses connection details.'); }
  finally { await reader.cancel(); }
}
