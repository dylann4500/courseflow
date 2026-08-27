import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

export type ChatGPTUser = {
  userId: string;
  displayName: string;
  email: string;
  fullName: string | null;
};

type SessionPayload = ChatGPTUser & { expiresAt: number };

export const SESSION_COOKIE = 'courseflow_session';
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: 60 * 60 * 24 * 30,
};

function encode(value: string | Uint8Array) {
  return Buffer.from(value).toString('base64url');
}

async function signature(value: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error('SESSION_SECRET is not configured.');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return encode(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))));
}

function equal(left: string, right: string) {
  if (left.length !== right.length) return false;
  let result = 0;
  for (let index = 0; index < left.length; index += 1) result |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return result === 0;
}

export async function createSessionValue(user: ChatGPTUser) {
  const payload = encode(JSON.stringify({ ...user, expiresAt: Date.now() + SESSION_COOKIE_OPTIONS.maxAge * 1000 }));
  return `${payload}.${await signature(payload)}`;
}

export async function getChatGPTUser(): Promise<ChatGPTUser | null> {
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  const secret = process.env.SESSION_SECRET;
  if (!value || !secret) return null;
  const [payload, providedSignature] = value.split('.');
  if (!payload || !providedSignature || !equal(providedSignature, await signature(payload))) return null;

  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SessionPayload;
    if (session.expiresAt < Date.now() || !session.userId || !session.email) return null;
    return {
      userId: session.userId,
      displayName: session.displayName,
      email: session.email,
      fullName: session.fullName,
    };
  } catch {
    return null;
  }
}

export async function requireChatGPTUser(returnTo: string): Promise<ChatGPTUser> {
  const user = await getChatGPTUser();
  if (user) return user;
  redirect(chatGPTSignInPath(returnTo));
}

export function chatGPTSignInPath(returnTo: string): string {
  return `/api/integrations/google/start?return_to=${encodeURIComponent(safeRelativeReturnPath(returnTo))}`;
}

export function chatGPTSignOutPath(returnTo = '/'): string {
  return `/api/auth/signout?return_to=${encodeURIComponent(safeRelativeReturnPath(returnTo))}`;
}

export function safeRelativeReturnPath(value: string): string {
  if (!value.startsWith('/') || value.startsWith('//')) return '/';
  try {
    const url = new URL(value, 'https://app.local');
    return url.origin === 'https://app.local' ? `${url.pathname}${url.search}${url.hash}` : '/';
  } catch {
    return '/';
  }
}
