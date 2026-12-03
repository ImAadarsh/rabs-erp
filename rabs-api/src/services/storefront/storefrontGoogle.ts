/** Verify a Google ID token (from Google Identity Services) for storefront sign-in. */
import { OAuth2Client } from 'google-auth-library';
import { env } from '@config/env.js';
import { unauthorized, bad } from './storefrontCore.js';

export interface GoogleProfile {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

export async function verifyGoogleIdToken(credential: string): Promise<GoogleProfile> {
  if (!env.GOOGLE_CLIENT_ID) throw bad('Google sign-in is not configured on the server.');
  const client = new OAuth2Client(env.GOOGLE_CLIENT_ID);
  try {
    const ticket = await client.verifyIdToken({ idToken: credential, audience: env.GOOGLE_CLIENT_ID });
    const payload = ticket.getPayload();
    if (!payload || !payload.sub || !payload.email) throw new Error('missing claims');
    return {
      sub: payload.sub,
      email: payload.email,
      name: payload.name || undefined,
      picture: payload.picture || undefined
    };
  } catch {
    throw unauthorized('Could not verify the Google sign-in token.');
  }
}
