/// <reference types="node" />
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { saveTickTickConnection } from '../_lib/firebaseAdmin.js';
import {
  normalizeTokenResponse,
  TICKTICK_SCOPE,
  TICKTICK_TOKEN_URL,
  verifySignedState,
} from '../_lib/ticktickLogic.js';
import {
  enforceHttpMethod,
  readQueryParam,
  requireServerConfig,
  setNoStoreHeader,
} from '../_lib/ticktickServer.js';

function redirectWithStatus(res: VercelResponse, status: 'connected' | 'denied' | 'error'): void {
  res.redirect(302, `/?ticktick=${status}`);
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  setNoStoreHeader(res);
  if (!enforceHttpMethod(req, res, 'GET')) return;

  const config = requireServerConfig(res);
  if (!config) return;

  const oauthError = readQueryParam(req.query, 'error');
  if (oauthError) {
    redirectWithStatus(res, oauthError === 'access_denied' ? 'denied' : 'error');
    return;
  }

  const state = readQueryParam(req.query, 'state');
  const code = readQueryParam(req.query, 'code');

  const verified = verifySignedState(state || '', config.ticktickStateSecret);
  if (!verified.valid || !verified.payload || !code) {
    redirectWithStatus(res, 'error');
    return;
  }

  const uid = verified.payload.uid;

  try {
    const basicCredentials = Buffer.from(
      `${config.ticktickClientId}:${config.ticktickClientSecret}`,
      'utf8'
    ).toString('base64');

    const body = new URLSearchParams({
      code,
      grant_type: 'authorization_code',
      scope: TICKTICK_SCOPE,
      redirect_uri: config.ticktickRedirectUri,
    });

    const tokenRes = await fetch(TICKTICK_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${basicCredentials}`,
      },
      body: body.toString(),
    });

    if (!tokenRes.ok) {
      redirectWithStatus(res, 'error');
      return;
    }

    const tokenJson: unknown = await tokenRes.json();
    const record = normalizeTokenResponse(tokenJson);
    await saveTickTickConnection(uid, record, config.firebase);

    redirectWithStatus(res, 'connected');
  } catch {
    redirectWithStatus(res, 'error');
  }
}
