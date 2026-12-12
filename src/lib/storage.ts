import type { AppSettings, IncidentRecord } from '../types';

const DB_NAME = 'resq_ai_offline_db';
const DB_VERSION = 1;
const INCIDENTS_STORE = 'incidents';
const SEEN_IDS_STORE = 'seen_packet_ids';
const SETTINGS_KEY = 'resq_ai_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  ackTimeoutSeconds: 300, // 5 minutes configurable SLA
  encryptLocalPackets: true,
  retentionDays: 14,
  minimizePersonalData: true,
  preferredLanguage: 'English',
  demoOfflineSimulated: false,
};

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(INCIDENTS_STORE)) {
        db.createObjectStore(INCIDENTS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SEEN_IDS_STORE)) {
        db.createObjectStore(SEEN_IDS_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveIncidentToIDB(incident: IncidentRecord): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(INCIDENTS_STORE, 'readwrite');
      tx.objectStore(INCIDENTS_STORE).put(incident);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Fallback to localStorage if IndexedDB is blocked
    const existing = loadIncidentsFallback();
    const idx = existing.findIndex((x) => x.id === incident.id);
    if (idx >= 0) existing[idx] = incident;
    else existing.unshift(incident);
    localStorage.setItem('resq_ai_incidents_fallback', JSON.stringify(existing.slice(0, 50)));
  }
}

export async function saveAllIncidentsToIDB(list: IncidentRecord[]): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(INCIDENTS_STORE, 'readwrite');
      const store = tx.objectStore(INCIDENTS_STORE);
      for (const item of list) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    localStorage.setItem('resq_ai_incidents_fallback', JSON.stringify(list.slice(0, 50)));
  }
}

export async function getAllIncidentsFromIDB(): Promise<IncidentRecord[]> {
  try {
    const db = await openDB();
    const result = await new Promise<IncidentRecord[]>((resolve, reject) => {
      const tx = db.transaction(INCIDENTS_STORE, 'readonly');
      const req = tx.objectStore(INCIDENTS_STORE).getAll();
      req.onsuccess = () => resolve(req.result as IncidentRecord[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch {
    return loadIncidentsFallback();
  }
}

function loadIncidentsFallback(): IncidentRecord[] {
  try {
    const raw = localStorage.getItem('resq_ai_incidents_fallback');
    return raw ? (JSON.parse(raw) as IncidentRecord[]) : [];
  } catch {
    return [];
  }
}

export async function markPacketSeen(incidentId: string): Promise<boolean> {
  try {
    const db = await openDB();
    const alreadySeen = await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(SEEN_IDS_STORE, 'readwrite');
      const store = tx.objectStore(SEEN_IDS_STORE);
      const getReq = store.get(incidentId);
      getReq.onsuccess = () => {
        if (getReq.result) {
          resolve(true);
        } else {
          store.put({ id: incidentId, seenAt: new Date().toISOString() });
          resolve(false);
        }
      };
      getReq.onerror = () => reject(getReq.error);
    });
    db.close();
    return alreadySeen;
  } catch {
    return false;
  }
}

export async function getSeenPacketCount(): Promise<number> {
  try {
    const db = await openDB();
    const count = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(SEEN_IDS_STORE, 'readonly');
      const req = tx.objectStore(SEEN_IDS_STORE).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return count;
  } catch {
    return 0;
  }
}

export async function purgeExpiredLocalRecords(retentionDays: number): Promise<number> {
  const cutoff = Date.now() - retentionDays * 86400_000;
  const all = await getAllIncidentsFromIDB();
  const toDelete = all.filter((i) => new Date(i.createdAt).getTime() < cutoff);
  if (toDelete.length === 0) return 0;
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(INCIDENTS_STORE, 'readwrite');
      const store = tx.objectStore(INCIDENTS_STORE);
      for (const item of toDelete) {
        store.delete(item.id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
  return toDelete.length;
}

export async function clearAllLocalRecords(): Promise<void> {
  localStorage.removeItem('resq_ai_incidents_fallback');
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([INCIDENTS_STORE, SEEN_IDS_STORE], 'readwrite');
      tx.objectStore(INCIDENTS_STORE).clear();
      tx.objectStore(SEEN_IDS_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
