/// <reference types="node" />
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { FirebaseAdminConfig } from './firebaseAdmin.js';
import { verifyFirebaseBearerToken } from './firebaseAdmin.js';

export interface ServerConfig {
  ticktickClientId: string;
  ticktickClientSecret: string;
  ticktickRedirectUri: string;
  ticktickStateSecret: string;
  firebase: FirebaseAdminConfig;
}

const REQUIRED_ENV_NAMES = [
  'TICKTICK_CLIENT_ID',
  'TICKTICK_CLIENT_SECRET',
  'TICKTICK_REDIRECT_URI',
  'TICKTICK_STATE_SECRET',
  'FIREBASE_PROJECT_ID',
  'FIRESTORE_DATABASE_ID',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
] as const;

export function setNoStoreHeader(res: VercelResponse): void {
  res.setHeader('Cache-Control', 'no-store');
}

export function enforceHttpMethod(
  req: VercelRequest,
  res: VercelResponse,
  expectedMethod: 'GET' | 'POST'
): boolean {
  if (req.method !== expectedMethod) {
    res.setHeader('Allow', expectedMethod);
    res.status(405).json({ error: 'method_not_allowed' });
    return false;
  }
  return true;
}

export function readServerConfig(): ServerConfig | null {
  for (const name of REQUIRED_ENV_NAMES) {
    const val = process.env[name];
    if (!val || !val.trim()) {
      return null;
    }
  }

  return {
    ticktickClientId: process.env.TICKTICK_CLIENT_ID!.trim(),
    ticktickClientSecret: process.env.TICKTICK_CLIENT_SECRET!.trim(),
    ticktickRedirectUri: process.env.TICKTICK_REDIRECT_URI!.trim(),
    ticktickStateSecret: process.env.TICKTICK_STATE_SECRET!.trim(),
    firebase: {
      projectId: process.env.FIREBASE_PROJECT_ID!.trim(),
      databaseId: process.env.FIRESTORE_DATABASE_ID!.trim(),
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL!.trim(),
      privateKey: process.env.FIREBASE_PRIVATE_KEY!,
    },
  };
}

export function requireServerConfig(res: VercelResponse): ServerConfig | null {
  const config = readServerConfig();
  if (!config) {
    res.status(503).json({ error: 'not_configured' });
    return null;
  }
  return config;
}

export async function requireAuthenticatedUid(
  req: VercelRequest,
  res: VercelResponse,
  config: ServerConfig
): Promise<string | null> {
  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
  const uid = await verifyFirebaseBearerToken(authHeader, config.firebase);
  if (!uid) {
    res.status(401).json({ error: 'unauthorized' });
    return null;
  }
  return uid;
}

export function readQueryParam(
  query: VercelRequest['query'],
  key: string
): string | undefined {
  const raw = query[key];
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0];
  return undefined;
}
