import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  CategoryId,
  PollingLogEntry,
  StoredBookmark,
  StoredIncident,
  WatchZone,
} from '../types.ts';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

const sanitizeId = (raw: string): string =>
  raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120) || `id-${Date.now()}`;

// --- Encrypted Analyst Incidents ---

export async function loadCloudIncidents(uid: string): Promise<StoredIncident[]> {
  const path = `users/${uid}/incidents`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          category: data.category as CategoryId,
          state: String(data.state ?? ''),
          eventDate: String(data.eventDate ?? ''),
          verified: Boolean(data.verified),
          cipherEnvelope: String(data.cipherEnvelope ?? ''),
          createdAt: data.createdAt?.toDate?.()?.toISOString?.() ?? '',
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudIncident(
  uid: string,
  incident: { id: string; category: CategoryId; state: string; eventDate: string; verified: boolean; cipherEnvelope: string }
): Promise<void> {
  const id = sanitizeId(incident.id);
  const path = `users/${uid}/incidents/${id}`;
  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      category: incident.category,
      state: incident.state.slice(0, 80),
      eventDate: incident.eventDate.slice(0, 32),
      verified: incident.verified,
      cipherEnvelope: incident.cipherEnvelope.slice(0, 16000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleCloudIncidentVerified(uid: string, id: string, verified: boolean): Promise<void> {
  const safeId = sanitizeId(id);
  const path = `users/${uid}/incidents/${safeId}`;
  try {
    await updateDoc(doc(db, path), {
      verified,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudIncident(uid: string, id: string): Promise<void> {
  const safeId = sanitizeId(id);
  const path = `users/${uid}/incidents/${safeId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Encrypted Bookmarks ---

export async function loadCloudBookmarks(uid: string): Promise<StoredBookmark[]> {
  const path = `users/${uid}/bookmarks`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          itemId: String(data.itemId ?? d.id),
          category: data.category as CategoryId,
          cipherEnvelope: String(data.cipherEnvelope ?? ''),
          createdAt: data.createdAt?.toDate?.()?.toISOString?.() ?? '',
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudBookmark(
  uid: string,
  bookmark: { itemId: string; category: CategoryId; cipherEnvelope: string }
): Promise<void> {
  const id = sanitizeId(bookmark.itemId);
  const path = `users/${uid}/bookmarks/${id}`;
  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      itemId: id,
      category: bookmark.category.slice(0, 40),
      cipherEnvelope: bookmark.cipherEnvelope.slice(0, 16000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudBookmark(uid: string, itemId: string): Promise<void> {
  const id = sanitizeId(itemId);
  const path = `users/${uid}/bookmarks/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Watch Zones (AOIs) ---

export async function loadCloudWatchZones(uid: string): Promise<WatchZone[]> {
  const path = `users/${uid}/aois`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? d.id),
        label: String(data.label ?? ''),
        lat: Number(data.lat ?? 21.2),
        lon: Number(data.lon ?? 96.1),
        radiusKm: Number(data.radiusKm ?? 75),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudWatchZone(uid: string, zone: WatchZone): Promise<void> {
  const id = sanitizeId(zone.name);
  const path = `users/${uid}/aois/${id}`;
  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      name: id.slice(0, 80),
      label: zone.label.slice(0, 120),
      lat: Math.min(29, Math.max(9, zone.lat)),
      lon: Math.min(102, Math.max(91.5, zone.lon)),
      radiusKm: Math.min(500, Math.max(5, zone.radiusKm)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudWatchZone(uid: string, name: string): Promise<void> {
  const id = sanitizeId(name);
  const path = `users/${uid}/aois/${id}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Encrypted User Vault (Keywords & Preferences) ---

export async function saveCloudUserVault(uid: string, cipherEnvelope: string): Promise<void> {
  const path = `users/${uid}/preferences/vault`;
  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      cipherEnvelope: cipherEnvelope.slice(0, 24000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudUserVault(uid: string): Promise<string | null> {
  const path = `users/${uid}/preferences`;
  try {
    const snap = await getDocs(query(collection(db, path), where('ownerId', '==', uid), limit(5)));
    const found = snap.docs.find((d) => d.id === 'vault');
    return found ? String(found.data().cipherEnvelope ?? '') : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// --- Polling Health Logs ---

export async function saveCloudPollingLog(uid: string, entry: Omit<PollingLogEntry, 'id' | 'createdAt'>): Promise<void> {
  const id = `log-${Date.now().toString(36)}`;
  const path = `users/${uid}/pollingLogs/${id}`;
  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      status: entry.status,
      feedsOk: Math.max(0, Math.min(500, entry.feedsOk)),
      feedsFailed: Math.max(0, Math.min(500, entry.feedsFailed)),
      itemsCount: Math.max(0, Math.min(10000, entry.itemsCount)),
      durationMs: Math.max(0, Math.min(300000, entry.durationMs)),
      agentSummary: entry.agentSummary.slice(0, 600),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadCloudPollingLogs(uid: string): Promise<PollingLogEntry[]> {
  const path = `users/${uid}/pollingLogs`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(20));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          status: data.status as PollingLogEntry['status'],
          feedsOk: Number(data.feedsOk ?? 0),
          feedsFailed: Number(data.feedsFailed ?? 0),
          itemsCount: Number(data.itemsCount ?? 0),
          durationMs: Number(data.durationMs ?? 0),
          agentSummary: String(data.agentSummary ?? ''),
          createdAt: data.createdAt?.toDate?.()?.toISOString?.() ?? '',
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
