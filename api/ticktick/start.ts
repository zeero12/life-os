/// <reference types="node" />
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { buildTickTickAuthorizeUrl, createSignedState } from '../_lib/ticktickLogic.js';
import {
  enforceHttpMethod,
  requireAuthenticatedUid,
  requireServerConfig,
  setNoStoreHeader,
} from '../_lib/ticktickServer.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  setNoStoreHeader(res);
  if (!enforceHttpMethod(req, res, 'POST')) return;

  const config = requireServerConfig(res);
  if (!config) return;

  const uid = await requireAuthenticatedUid(req, res, config);
  if (!uid) return;

  try {
    const state = createSignedState(uid, config.ticktickStateSecret);
    const url = buildTickTickAuthorizeUrl({
      clientId: config.ticktickClientId,
      redirectUri: config.ticktickRedirectUri,
      state,
    });
    res.status(200).json({ url });
  } catch {
    res.status(500).json({ error: 'start_failed' });
  }
}
