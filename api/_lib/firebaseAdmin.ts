/// <reference types="node" />
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { NormalizedTokenRecord, StoredTickTickConnection } from './ticktickLogic.js';

export const TICKTICK_COLLECTION = 'ticktickConnections';

export interface FirebaseAdminConfig {
  projectId: string;
  databaseId: string;
  clientEmail: string;
  privateKey: string;
}

let cachedApp: App | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedKey: string | null = null;

function ensureAdminServices(config: FirebaseAdminConfig): { auth: Auth; db: Firestore } {
  const configKey = `${config.projectId}::${config.databaseId}::${config.clientEmail}`;
  if (cachedApp && cachedAuth && cachedDb && cachedKey === configKey) {
    return { auth: cachedAuth, db: cachedDb };
  }

  const privateKey = config.privateKey.replace(/\\n/g, '\n');
  const existingApps = getApps();
  const app =
    existingApps.length > 0
      ? existingApps[0]
      : initializeApp({
          credential: cert({
            projectId: config.projectId,
            clientEmail: config.clientEmail,
            privateKey,
          }),
          projectId: config.projectId,
        });

  cachedApp = app;
  cachedAuth = getAuth(app);
  cachedDb = getFirestore(app, config.databaseId);
  cachedKey = configKey;

  return { auth: cachedAuth, db: cachedDb };
}

export async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
  config: FirebaseAdminConfig
): Promise<string | null> {
  if (!authHeader || typeof authHeader !== 'string') {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match || !match[1]) {
    return null;
  }

  const idToken = match[1].trim();
  if (!idToken) {
    return null;
  }

  try {
    const { auth } = ensureAdminServices(config);
    const decoded = await auth.verifyIdToken(idToken);
    return decoded.uid || null;
  } catch {
    return null;
  }
}

export async function getTickTickConnection(
  uid: string,
  config: FirebaseAdminConfig
): Promise<StoredTickTickConnection | null> {
  const { db } = ensureAdminServices(config);
  const snap = await db.collection(TICKTICK_COLLECTION).doc(uid).get();
  if (!snap.exists) {
    return null;
  }
  return (snap.data() as StoredTickTickConnection) || null;
}

export async function saveTickTickConnection(
  uid: string,
  record: NormalizedTokenRecord,
  config: FirebaseAdminConfig
): Promise<void> {
  const { db } = ensureAdminServices(config);
  await db.collection(TICKTICK_COLLECTION).doc(uid).set(record);
}

export async function markTickTickReauthorizationRequired(
  uid: string,
  config: FirebaseAdminConfig
): Promise<void> {
  const { db } = ensureAdminServices(config);
  await db.collection(TICKTICK_COLLECTION).doc(uid).set(
    {
      status: 'reauthorization_required',
      updatedAt: Date.now(),
    },
    { merge: true }
  );
}

export async function deleteTickTickConnection(
  uid: string,
  config: FirebaseAdminConfig
): Promise<void> {
  const { db } = ensureAdminServices(config);
  await db.collection(TICKTICK_COLLECTION).doc(uid).delete();
}
