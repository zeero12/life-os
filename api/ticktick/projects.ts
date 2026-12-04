/// <reference types="node" />
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  getTickTickConnection,
  markTickTickReauthorizationRequired,
} from '../_lib/firebaseAdmin.js';
import {
  computeConnectionStatus,
  filterTickTickProjects,
  TICKTICK_API_BASE,
} from '../_lib/ticktickLogic.js';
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
    if (!connection) {
      res.status(404).json({ error: 'not_connected' });
      return;
    }

    const status = computeConnectionStatus(connection);
    if (
      !connection.accessToken ||
      status.status === 'reauthorization_required' ||
      status.expired
    ) {
      res.status(401).json({ error: 'reconnect_required' });
      return;
    }

    const apiRes = await fetch(`${TICKTICK_API_BASE}/project`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${connection.accessToken}`,
      },
    });

    if (apiRes.status === 401 || apiRes.status === 403) {
      await markTickTickReauthorizationRequired(uid, config.firebase);
      res.status(401).json({ error: 'reconnect_required' });
      return;
    }

    if (apiRes.status === 429) {
      res.status(429).json({
        error: 'rate_limited',
        message: 'TickTick rate limit reached. Please wait a moment and try again.',
      });
      return;
    }

    if (!apiRes.ok) {
      res.status(502).json({
        error: 'ticktick_api_error',
        message: 'Could not load projects from TickTick right now.',
      });
      return;
    }

    const rawProjects: unknown = await apiRes.json();
    const projects = filterTickTickProjects(rawProjects);
    res.status(200).json({ projects });
  } catch {
    res.status(500).json({ error: 'projects_failed' });
  }
}
