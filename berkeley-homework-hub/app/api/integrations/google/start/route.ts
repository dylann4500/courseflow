import { getChatGPTUser } from '../../../../chatgpt-auth';
import { beginGoogleOAuth } from '../../../../../lib/google-calendar';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  const authorizationUrl = await beginGoogleOAuth(user?.userId);
  if (!authorizationUrl) return Response.redirect(new URL('/?google=setup_required', request.url), 303);
  return Response.redirect(authorizationUrl, 303);
}
