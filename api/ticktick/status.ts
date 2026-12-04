/// <reference types="node" />
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getTickTickConnection } from '../_lib/firebaseAdmin.js';
import { computeConnectionStatus } from '../_lib/ticktickLogic.js';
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
    const connection = await getTickTickConnection(uid, config.firebase);
    const status = computeConnectionStatus(connection);
    res.status(200).json(status);
  } catch {
    res.status(500).json({ error: 'status_failed' });
  }
}
