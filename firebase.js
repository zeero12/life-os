import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  signOut,
  onAuthStateChanged
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  collection,
  getDoc,
  getDocs,
  getDocFromServer,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp
} from 'firebase/firestore';
import firebaseConfig from './firebase-applet-config.json';

// ============================================================================
// 1. INITIALIZATION
// ============================================================================
const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

// ============================================================================
// 2. STRUCTURED FIRESTORE ERROR HANDLER & FRIENDLY AUTH ERROR MAPPER
// ============================================================================
export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
};

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function mapFirebaseAuthError(error) {
  const code = error?.code || '';
  const msg = error?.message || '';

  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email address already exists. Please log in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      return 'Incorrect email address or password. Please verify your credentials and try again.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many unsuccessful attempts. Please wait a moment or reset your password.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact support.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in the Firebase Console (Authentication → Sign-in method → Enable Email/Password), or use Google Sign-In below.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing authentication.';
    case 'auth/requires-recent-login':
      return 'Your session has expired. Please log in again to continue.';
    default:
      if (msg.includes('network')) {
        return 'Network connectivity issue detected. Please check your connection.';
      }
      return 'Authentication could not be completed. Please check your details and try again.';
  }
}

// ============================================================================
// 3. BOOT CONNECTION VALIDATION
// ============================================================================
export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  testConnection();
}

// ============================================================================
// 4. SHEET KEY MAPPING & PAYLOAD SANITIZATION
// ============================================================================
export const SHEET_KEY_MAP = {
  sheet1: 'sheet1_values',
  sheet2: 'sheet2_goals',
  sheet3: 'sheet3_milestones',
  sheet4: 'sheet4_weekly_tasks',
  sheet5: 'sheet5_nightly_sessions',
  sheet6: 'sheet6_streaks',
  sheet7: 'sheet7_anti_goals',
  sheet8: 'sheet8_sacrifices',
  sheet9: 'sheet9_not_to_do'
};

export const DOC_ID_TO_SHORT_KEY = Object.fromEntries(
  Object.entries(SHEET_KEY_MAP).map(([shortKey, docId]) => [docId, shortKey])
);

const VALID_SHEET_DOC_IDS = new Set(Object.values(SHEET_KEY_MAP));

function resolveCanonicalSheetId(keyOrId) {
  if (VALID_SHEET_DOC_IDS.has(keyOrId)) return keyOrId;
  if (SHEET_KEY_MAP[keyOrId]) return SHEET_KEY_MAP[keyOrId];
  throw new Error(`Unrecognized sheet identifier: ${keyOrId}`);
}

function sanitizeTheme(theme) {
  return theme === 'light' ? 'light' : 'dark';
}

function sanitizeActiveSheet(sheetNum) {
  const num = parseInt(sheetNum, 10);
  if (Number.isNaN(num) || num < 1 || num > 9) return 1;
  return num;
}

function sanitizeProfileName(name, email) {
  const trimmed = String(name || '').trim();
  if (trimmed.length >= 1) return trimmed.slice(0, 120);
  const fallback = String(email || 'Sovereign Planner').split('@')[0] || 'Sovereign Planner';
  return fallback.slice(0, 120);
}

function sanitizeEmail(email) {
  const trimmed = String(email || '').trim();
  if (trimmed.length >= 3) return trimmed.slice(0, 254);
  return 'user@lifefocus.local';
}

export function wrapSheetDataForFirestore(canonicalSheetId, rawData) {
  if (Array.isArray(rawData)) {
    return {
      items: [...rawData]
    };
  }
  if (rawData && typeof rawData === 'object') {
    if (canonicalSheetId === 'sheet6_streaks') {
      return {
        days: rawData
      };
    }
    const entries = Object.entries(rawData).slice(0, 40);
    return Object.fromEntries(entries);
  }
  return { items: [] };
}

export function unwrapSheetDataFromFirestore(canonicalSheetId, sheetData) {
  if (!sheetData || typeof sheetData !== 'object') return null;
  if (
    canonicalSheetId === 'sheet1_values' ||
    canonicalSheetId === 'sheet2_goals' ||
    canonicalSheetId === 'sheet3_milestones' ||
    canonicalSheetId === 'sheet5_nightly_sessions' ||
    canonicalSheetId === 'sheet7_anti_goals' ||
    canonicalSheetId === 'sheet9_not_to_do'
  ) {
    return Array.isArray(sheetData.items) ? sheetData.items : [];
  }
  if (canonicalSheetId === 'sheet6_streaks') {
    if (sheetData.days && typeof sheetData.days === 'object') {
      return sheetData.days;
    }
    return sheetData;
  }
  return sheetData;
}

// ============================================================================
// 5. AUTHENTICATION OPERATIONS
// ============================================================================
export function getCurrentUser() {
  const u = auth.currentUser;
  if (!u) return null;
  return {
    uid: u.uid,
    displayName: u.displayName || (u.email ? u.email.split('@')[0] : 'Sovereign User'),
    email: u.email || '',
    photoURL: u.photoURL || '',
    emailVerified: Boolean(u.emailVerified)
  };
}

export async function getIdTokenForApi() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  return user.getIdToken();
}

export async function registerWithEmail({ fullName, email, password }) {
  const cleanName = String(fullName || '').trim();
  const cleanEmail = String(email || '').trim();
  const cleanPassword = String(password || '');

  if (!cleanName) {
    throw new Error('Please enter your full name.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (cleanPassword.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  try {
    const credential = await createUserWithEmailAndPassword(auth, cleanEmail, cleanPassword);
    await updateProfile(credential.user, { displayName: cleanName.slice(0, 120) });
    try {
      await sendEmailVerification(credential.user);
    } catch (verifyErr) {
      console.warn('Verification email could not be sent immediately:', verifyErr);
    }
    return getCurrentUser();
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function loginWithEmail({ email, password }) {
  const cleanEmail = String(email || '').trim();
  const cleanPassword = String(password || '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (!cleanPassword) {
    throw new Error('Please enter your password.');
  }

  try {
    await signInWithEmailAndPassword(auth, cleanEmail, cleanPassword);
    return getCurrentUser();
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function loginWithGooglePopup() {
  try {
    await signInWithPopup(auth, googleProvider);
    return getCurrentUser();
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function sendPasswordReset(email) {
  const cleanEmail = String(email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter the valid email address associated with your account.');
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function resendVerificationEmail() {
  const user = auth.currentUser;
  if (!user) throw new Error('No active user session found.');
  try {
    await sendEmailVerification(user);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function refreshCurrentUserStatus() {
  const user = auth.currentUser;
  if (!user) return null;
  await user.reload();
  return getCurrentUser();
}

// Track in-flight Firestore write promises so logout can await them safely
const pendingWritePromises = new Set();
const clientSheetTimestamps = {};
let clientPrefsTimestamp = 0;

function trackWritePromise(promise) {
  pendingWritePromises.add(promise);
  promise.finally(() => {
    pendingWritePromises.delete(promise);
  });
  return promise;
}

export async function flushPendingWrites() {
  if (pendingWritePromises.size > 0) {
    await Promise.allSettled(Array.from(pendingWritePromises));
  }
}

export async function logoutUser() {
  await flushPendingWrites();
  await signOut(auth);
}

export function subscribeToAuthChanges(callback) {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      callback(null);
      return;
    }
    callback({
      uid: user.uid,
      displayName: user.displayName || (user.email ? user.email.split('@')[0] : 'Sovereign User'),
      email: user.email || '',
      photoURL: user.photoURL || '',
      emailVerified: Boolean(user.emailVerified)
    });
  });
}

// ============================================================================
// 6. USER-SPECIFIC FIRESTORE WORKSPACE OPERATIONS (/users/{uid})
// ============================================================================

const parentDocInFlight = new Map();

/**
 * Ensures the parent `/users/{uid}` Master Gate document exists.
 * Deduplicates concurrent calls for the same UID to prevent race conditions.
 */
async function ensureParentUserDoc(uid, initialized = false) {
  const key = `${uid}:${initialized ? '1' : '0'}`;
  if (parentDocInFlight.has(key)) {
    return parentDocInFlight.get(key);
  }
  // If a creation (false) is already in flight and we also want false, await it
  if (!initialized && parentDocInFlight.has(`${uid}:1`)) {
    return parentDocInFlight.get(`${uid}:1`);
  }

  const run = (async () => {
    // Wait for any pending uninitialized parent doc creation before upgrading to initialized=true
    if (initialized && parentDocInFlight.has(`${uid}:0`)) {
      try {
        await parentDocInFlight.get(`${uid}:0`);
      } catch (_) {
        // Proceed to check/create
      }
    }

    const userPath = `users/${uid}`;
    const userRef = doc(db, 'users', uid);

    try {
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        try {
          await setDoc(userRef, {
            uid,
            initialized: Boolean(initialized),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        } catch (createErr) {
          handleFirestoreError(createErr, OperationType.CREATE, userPath);
        }
      } else if (initialized && snap.data().initialized !== true) {
        try {
          await updateDoc(userRef, {
            initialized: true,
            updatedAt: serverTimestamp()
          });
        } catch (updateErr) {
          handleFirestoreError(updateErr, OperationType.UPDATE, userPath);
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, userPath);
    }
  })();

  parentDocInFlight.set(key, run);
  try {
    await run;
  } finally {
    parentDocInFlight.delete(key);
  }
}

/**
 * Checks whether the current authenticated user's Firestore workspace is already initialized,
 * and ensures the parent `/users/{uid}` Master Gate document exists immediately.
 */
export async function checkUserWorkspaceStatus() {
  const user = auth.currentUser;
  if (!user) return { exists: false, initialized: false };

  const uid = user.uid;
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await ensureParentUserDoc(uid, false);
      return { exists: true, initialized: false };
    }
    const data = snap.data();
    return {
      exists: true,
      initialized: Boolean(data.initialized)
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }
}

/**
 * Saves or updates `/users/{uid}/profile/main`.
 */
export async function saveUserProfileToCloud({ name, email }) {
  const user = auth.currentUser;
  if (!user) return;
  const uid = user.uid;
  await ensureParentUserDoc(uid, false);

  const profilePath = `users/${uid}/profile/main`;
  const profileRef = doc(db, 'users', uid, 'profile', 'main');
  const cleanName = sanitizeProfileName(name || user.displayName, email || user.email);
  const cleanEmail = sanitizeEmail(email || user.email);

  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      await setDoc(profileRef, {
        uid,
        name: cleanName,
        email: cleanEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    } else {
      await updateDoc(profileRef, {
        name: cleanName,
        email: cleanEmail,
        updatedAt: serverTimestamp()
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }
}

/**
 * Saves or updates `/users/{uid}/preferences/main`.
 */
export async function savePreferencesToCloud({ theme, activeSheet }) {
  const user = auth.currentUser;
  if (!user) return;
  const uid = user.uid;

  const task = (async () => {
    await ensureParentUserDoc(uid, false);
    const prefPath = `users/${uid}/preferences/main`;
    const prefRef = doc(db, 'users', uid, 'preferences', 'main');
    const nowMs = Date.now();
    clientPrefsTimestamp = nowMs;

    try {
      const snap = await getDoc(prefRef);
      if (!snap.exists()) {
        await setDoc(prefRef, {
          uid,
          theme: sanitizeTheme(theme),
          activeSheet: sanitizeActiveSheet(activeSheet),
          clientUpdatedAt: nowMs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      } else {
        const updates = {
          clientUpdatedAt: nowMs,
          updatedAt: serverTimestamp()
        };
        if (theme !== undefined) updates.theme = sanitizeTheme(theme);
        if (activeSheet !== undefined) updates.activeSheet = sanitizeActiveSheet(activeSheet);
        await updateDoc(prefRef, updates);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, prefPath);
    }
  })();

  return trackWritePromise(task);
}

/**
 * Saves an individual sheet (`sheet1`..`sheet8` or canonical `sheet1_values`..`sheet8_sacrifices`)
 * under `/users/{uid}/sheets/{canonicalSheetId}`.
 */
export async function saveSheetToCloud(shortKeyOrDocId, rawData) {
  const user = auth.currentUser;
  if (!user) return;
  const uid = user.uid;
  const canonicalSheetId = resolveCanonicalSheetId(shortKeyOrDocId);

  const task = (async () => {
    await ensureParentUserDoc(uid, false);
    const sheetPath = `users/${uid}/sheets/${canonicalSheetId}`;
    const sheetRef = doc(db, 'users', uid, 'sheets', canonicalSheetId);
    const wrappedData = wrapSheetDataForFirestore(canonicalSheetId, rawData);
    const nowMs = Date.now();
    clientSheetTimestamps[canonicalSheetId] = nowMs;

    try {
      const snap = await getDoc(sheetRef);
      if (!snap.exists()) {
        await setDoc(sheetRef, {
          uid,
          sheetId: canonicalSheetId,
          sheetData: wrappedData,
          clientUpdatedAt: nowMs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      } else {
        await updateDoc(sheetRef, {
          sheetData: wrappedData,
          clientUpdatedAt: nowMs,
          updatedAt: serverTimestamp()
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, sheetPath);
    }
  })();

  return trackWritePromise(task);
}

/**
 * Initializes or overwrites the complete user workspace in Firestore (`/users/{uid}`):
 * 1. Creates parent `/users/{uid}` (with `initialized: false` until all sheets succeed).
 * 2. Writes `/users/{uid}/profile/main`.
 * 3. Writes `/users/{uid}/preferences/main`.
 * 4. Writes all 8 `/users/{uid}/sheets/{sheetId}` documents.
 * 5. Marks `/users/{uid}` as `initialized: true`.
 */
export async function initializeUserWorkspace(workbookState, profileInfo = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Must be authenticated to initialize workspace.');
  const uid = user.uid;

  await ensureParentUserDoc(uid, false);

  await saveUserProfileToCloud({
    name: profileInfo.name || user.displayName || '',
    email: profileInfo.email || user.email || ''
  });

  await savePreferencesToCloud({
    theme: workbookState.theme || 'dark',
    activeSheet: workbookState.activeSheet || 1
  });

  const shortKeys = ['sheet1', 'sheet2', 'sheet3', 'sheet4', 'sheet5', 'sheet6', 'sheet7', 'sheet8', 'sheet9'];
  for (const shortKey of shortKeys) {
    if (workbookState[shortKey] !== undefined) {
      await saveSheetToCloud(shortKey, workbookState[shortKey]);
    }
  }

  await ensureParentUserDoc(uid, true);
}

/**
 * Saves all 8 sheets and preferences for an existing user (e.g. after Import Backup or Reset).
 */
export async function saveFullWorkbookToCloud(workbookState) {
  return initializeUserWorkspace(workbookState);
}

/**
 * Loads the authenticated user's complete workspace from Firestore.
 * Repairs any missing individual sheet using `defaultSeedState`.
 */
export async function loadUserWorkspaceFromCloud(defaultSeedState) {
  const user = auth.currentUser;
  if (!user) return null;
  const uid = user.uid;

  await ensureParentUserDoc(uid, false);

  const result = {
    theme: defaultSeedState.theme || 'dark',
    activeSheet: defaultSeedState.activeSheet || 1,
    profile: {
      name: user.displayName || (user.email ? user.email.split('@')[0] : 'Sovereign User'),
      email: user.email || ''
    }
  };

  // 1. Load Profile
  const profilePath = `users/${uid}/profile/main`;
  try {
    const profSnap = await getDoc(doc(db, 'users', uid, 'profile', 'main'));
    if (profSnap.exists()) {
      const pData = profSnap.data();
      result.profile = {
        name: pData.name || result.profile.name,
        email: pData.email || result.profile.email
      };
    } else {
      await saveUserProfileToCloud(result.profile);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, profilePath);
  }

  // 2. Load Preferences
  const prefPath = `users/${uid}/preferences/main`;
  try {
    const prefSnap = await getDoc(doc(db, 'users', uid, 'preferences', 'main'));
    if (prefSnap.exists()) {
      const prefData = prefSnap.data();
      result.theme = sanitizeTheme(prefData.theme);
      result.activeSheet = sanitizeActiveSheet(prefData.activeSheet);
      clientPrefsTimestamp = Number(prefData.clientUpdatedAt) || Date.now();
    } else {
      await savePreferencesToCloud({
        theme: result.theme,
        activeSheet: result.activeSheet
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, prefPath);
  }

  // 3. Load all 8 Sheets
  const sheetsCollectionPath = `users/${uid}/sheets`;
  try {
    const q = query(collection(db, 'users', uid, 'sheets'), where('uid', '==', uid));
    const snap = await getDocs(q);
    const loadedShortKeys = new Set();

    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const canonicalId = data.sheetId || docSnap.id;
      const shortKey = DOC_ID_TO_SHORT_KEY[canonicalId];
      if (shortKey) {
        loadedShortKeys.add(shortKey);
        result[shortKey] = unwrapSheetDataFromFirestore(canonicalId, data.sheetData);
        clientSheetTimestamps[canonicalId] = Number(data.clientUpdatedAt) || Date.now();
      }
    });

    // Repair any missing individual sheet from defaultSeedState
    for (const [shortKey, canonicalId] of Object.entries(SHEET_KEY_MAP)) {
      if (!loadedShortKeys.has(shortKey) && defaultSeedState[shortKey] !== undefined) {
        result[shortKey] = defaultSeedState[shortKey];
        await saveSheetToCloud(shortKey, defaultSeedState[shortKey]);
      }
    }

    await ensureParentUserDoc(uid, true);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, sheetsCollectionPath);
  }

  return result;
}

/**
 * Subscribes to real-time updates for the user's sheets and preferences across devices,
 * using `clientUpdatedAt` timestamps to avoid overwriting newer local state with stale data.
 */
export function subscribeToUserWorkspace({ onSheetsRemoteUpdate, onPreferencesRemoteUpdate, onSyncError }) {
  const user = auth.currentUser;
  if (!user) return () => {};

  const uid = user.uid;
  const prefPath = `users/${uid}/preferences/main`;
  const sheetsPath = `users/${uid}/sheets`;

  const unsubPrefs = onSnapshot(
    doc(db, 'users', uid, 'preferences', 'main'),
    (docSnap) => {
      if (docSnap.metadata.hasPendingWrites) return;
      if (docSnap.exists() && typeof onPreferencesRemoteUpdate === 'function') {
        const data = docSnap.data();
        const remoteTs = Number(data.clientUpdatedAt) || 0;
        if (remoteTs > clientPrefsTimestamp) {
          clientPrefsTimestamp = remoteTs;
          onPreferencesRemoteUpdate({
            theme: sanitizeTheme(data.theme),
            activeSheet: sanitizeActiveSheet(data.activeSheet)
          });
        }
      }
    },
    (error) => {
      if (typeof onSyncError === 'function') onSyncError(error);
      try {
        handleFirestoreError(error, OperationType.GET, prefPath);
      } catch (_) {
        // Logged via handleFirestoreError
      }
    }
  );

  const sheetsQuery = query(collection(db, 'users', uid, 'sheets'), where('uid', '==', uid));
  const unsubSheets = onSnapshot(
    sheetsQuery,
    (querySnap) => {
      if (querySnap.metadata.hasPendingWrites) return;
      const changedSheets = {};
      querySnap.docChanges().forEach((change) => {
        if (change.type === 'added' || change.type === 'modified') {
          const data = change.doc.data();
          const canonicalId = data.sheetId || change.doc.id;
          const shortKey = DOC_ID_TO_SHORT_KEY[canonicalId];
          const remoteTs = Number(data.clientUpdatedAt) || 0;
          const localTs = clientSheetTimestamps[canonicalId] || 0;

          if (shortKey && remoteTs > localTs) {
            clientSheetTimestamps[canonicalId] = remoteTs;
            changedSheets[shortKey] = unwrapSheetDataFromFirestore(canonicalId, data.sheetData);
          }
        }
      });

      if (Object.keys(changedSheets).length > 0 && typeof onSheetsRemoteUpdate === 'function') {
        onSheetsRemoteUpdate(changedSheets);
      }
    },
    (error) => {
      if (typeof onSyncError === 'function') onSyncError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, sheetsPath);
      } catch (_) {
        // Logged via handleFirestoreError
      }
    }
  );

  return () => {
    unsubPrefs();
    unsubSheets();
  };
}
