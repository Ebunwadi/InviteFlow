/**
 * Encrypted browser-local offline check-in package.
 *
 * The passphrase is never saved. IndexedDB only holds AES-GCM ciphertext
 * derived with PBKDF2. Use an independent passphrase for each gate device.
 * Never store unencrypted QR credentials, passcodes or guest names.
 */
export type OfflineManifest = {
  eventId: string;
  sessionId: string;
  eventName: string;
  sessionTitle: string;
  issuedAt: string;
  expiresAt: string;
  entryOpensAt: string;
  entryClosesAt: string;
  skippedOutdatedPasses: number;
  disclaimer: string;
  passes: Array<{
    passId: string; qrHash: string; codeHash: string;
    partyLabel: string;
    attendees: Array<{
      id: string; name: string; alreadyCheckedIn: boolean;
    }>;
  }>;
};
export type QueuedAdmission = {
  id: string;
  sessionId: string;
  attendeeId: string;
  name: string;
  credential: string;
  createdAt: string;
  status: 'PENDING' | 'SYNCED' | 'ALREADY_ADMITTED' | 'REJECTED';
  note: string;
};
export type OfflinePackage = {
  manifest: OfflineManifest;
  admissions: QueuedAdmission[];
};
type Stored = {
  id: string; eventId: string; sessionId: string;
  sessionTitle: string; expiresAt: string;
  salt: number[]; iv: number[]; encrypted: number[];
};
const DB_NAME = 'inviteflow-offline-gate-v1';
const STORE = 'encrypted-gate-packages';
const keyId = (eventId: string, sessionId: string) => eventId + ':' + sessionId;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onerror = () => reject(new Error('Encrypted offline storage unavailable'));
    req.onsuccess = () => resolve(req.result);
  });
}
async function dbAction<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const req = action(transaction.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error('Offline storage operation failed'));
      transaction.onerror = () => reject(new Error('Offline storage transaction failed'));
    });
  } finally { db.close(); }
}
async function aesKey(passphrase: string, salt: number[]) {
  if (passphrase.length < 12) throw new Error('Use a passphrase of at least 12 characters');
  const original = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'],
  );
  return crypto.subtle.deriveKey({
    name: 'PBKDF2', salt: new Uint8Array(salt),
    iterations: 250_000, hash: 'SHA-256',
  }, original, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function saveOfflinePackage(value: OfflinePackage, passphrase: string) {
  if (Date.now() >= Date.parse(value.manifest.expiresAt)) {
    throw new Error('This manifest has expired. Download a fresh one online.');
  }
  if (value.admissions.length > 2500) throw new Error('Too many offline admissions');
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)));
  const iv = Array.from(crypto.getRandomValues(new Uint8Array(12)));
  const key = await aesKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) }, key, plaintext,
  );
  await dbAction('readwrite', store => store.put({
    id: keyId(value.manifest.eventId, value.manifest.sessionId),
    eventId: value.manifest.eventId, sessionId: value.manifest.sessionId,
    sessionTitle: value.manifest.sessionTitle,
    expiresAt: value.manifest.expiresAt, salt, iv,
    encrypted: Array.from(new Uint8Array(encrypted)),
  } satisfies Stored));
}
export async function loadOfflinePackage(
  eventId: string, sessionId: string, passphrase: string,
): Promise<OfflinePackage> {
  const record = await dbAction<Stored | undefined>(
    'readonly', store => store.get(keyId(eventId, sessionId)),
  );
  if (!record) throw new Error('No saved offline roster for this session');
  if (Date.now() >= Date.parse(record.expiresAt)) {
    throw new Error('Offline roster has expired. Reconnect to download a fresh manifest.');
  }
  try {
    const key = await aesKey(passphrase, record.salt);
    const raw = await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: new Uint8Array(record.iv),
    }, key, new Uint8Array(record.encrypted));
    const result = JSON.parse(new TextDecoder().decode(raw)) as OfflinePackage;
    if (result.manifest.eventId !== eventId || result.manifest.sessionId !== sessionId) {
      throw new Error('Offline roster belongs to another session');
    }
    return result;
  } catch {
    throw new Error('Wrong passphrase or damaged encrypted offline roster');
  }
}
export async function listOfflinePackages(eventId: string): Promise<
  Array<{ sessionId: string; sessionTitle: string; expiresAt: string }>
> {
  const items = await dbAction<Stored[]>('readonly', store => store.getAll());
  return items.filter(item => item.eventId === eventId).map(item => ({
    sessionId: item.sessionId, sessionTitle: item.sessionTitle,
    expiresAt: item.expiresAt,
  }));
}
export async function removeOfflinePackage(eventId: string, sessionId: string) {
  await dbAction('readwrite', store => store.delete(keyId(eventId, sessionId)));
}
export function normaliseOfflineCredential(raw: string): string | null {
  if (raw.length > 100) return null;
  if (/^C1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/.test(raw)) return raw;
  const code = raw.toUpperCase().replace(/[\s-]+/g, '');
  return /^G[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/.test(code) ? code : null;
}
export async function findOfflinePass(manifest: OfflineManifest, input: string) {
  const credential = normaliseOfflineCredential(input);
  if (!credential || Date.now() >= Date.parse(manifest.expiresAt) ||
      Date.now() < Date.parse(manifest.entryOpensAt) ||
      Date.now() > Date.parse(manifest.entryClosesAt)) return null;
  const digest = await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(credential),
  );
  const hex = Array.from(new Uint8Array(digest))
    .map(v => v.toString(16).padStart(2, '0')).join('');
  const pass = manifest.passes.find(p => credential.startsWith('C1.')
    ? p.qrHash === hex : p.codeHash === hex);
  return pass ? { pass, credential } : null;
}
