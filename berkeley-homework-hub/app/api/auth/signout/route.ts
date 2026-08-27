import { NextResponse } from 'next/server';
import { safeRelativeReturnPath, SESSION_COOKIE } from '../../../chatgpt-auth';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const response = NextResponse.redirect(new URL(safeRelativeReturnPath(url.searchParams.get('return_to') ?? '/'), url.origin), 303);
  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return response;
}
