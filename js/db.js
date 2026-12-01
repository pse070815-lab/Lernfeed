// Lokale Datenspeicherung in IndexedDB inkl. navigator.storage.persist()

import { getTodayString, makeProgressKey } from './utils.js';
import { SAMPLE_DECK } from './sample-deck.js';

const DB_NAME = 'LernFeedDB';
const DB_VERSION = 1;

export const DEFAULT_SETTINGS = {
  id: 'settings',
  maxNewInfoPerDay: 8,
  dailyGoalCards: 20,
  creditCardsPerUnit: 10,
  creditMinutesPerUnit: 5,
  creditMaxMinutes: 60
};

export function createDefaultCredit() {
  return {
    id: 'credit',
    balanceMinutes: 0,
    earnedTodayMinutes: 0,
    spentTodayMinutes: 0,
    earnedTodayDate: getTodayString(),
    creditedCardsToday: [],
    cardFractionCarry: 0
  };
}

export function createDefaultStats() {
  return {
    id: 'stats',
    streakDays: 0,
    lastStudyDate: null,
    todayDate: getTodayString(),
    todayCardsCount: 0,
    todayNewInfoCount: 0,
    todayRatedCount: 0,
    todayCorrectCount: 0
  };
}

let dbPromise = null;

export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch (err) {
    console.warn('Persistent storage request failed:', err);
  }
  return false;
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('decks')) {
        db.createObjectStore('decks', { keyPath: 'deck' });
      }
      if (!db.objectStoreNames.contains('progress')) {
        const pStore = db.createObjectStore('progress', { keyPath: 'key' });
        pStore.createIndex('by_deck', 'deck', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaktion abgebrochen'));
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function initStorage() {
  await requestPersistentStorage();
  const db = await openDB();

  // Prüfen, ob App zum ersten Mal geöffnet wird -> Beispiel-Deck und Standardwerte anlegen
  const initFlag = await getMeta('initialized');
  if (!initFlag) {
    const tx = db.transaction(['decks', 'meta'], 'readwrite');
    tx.objectStore('decks').put({
      ...SAMPLE_DECK,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    tx.objectStore('meta').put({ ...DEFAULT_SETTINGS });
    tx.objectStore('meta').put(createDefaultCredit());
    tx.objectStore('meta').put(createDefaultStats());
    tx.objectStore('meta').put({ id: 'initialized', value: true, createdAt: Date.now() });
    await txDone(tx);
  }
}

export async function getAllDecks() {
  const db = await openDB();
  const tx = db.transaction('decks', 'readonly');
  const decks = await reqPromise(tx.objectStore('decks').getAll());
  return decks.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export async function getDeck(deckName) {
  const db = await openDB();
  const tx = db.transaction('decks', 'readonly');
  return reqPromise(tx.objectStore('decks').get(deckName));
}

/**
 * Deck speichern oder aktualisieren.
 * Bei gleichem Namen bleibt der Fortschritt unter Deckname + id vollständig erhalten.
 */
export async function upsertDeck(deckObj) {
  const db = await openDB();
  const existing = await getDeck(deckObj.deck);
  const now = Date.now();
  const record = {
    deck: deckObj.deck,
    fach: deckObj.fach,
    karten: deckObj.karten,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now
  };
  const tx = db.transaction('decks', 'readwrite');
  tx.objectStore('decks').put(record);
  await txDone(tx);
  return { updated: Boolean(existing), deck: record };
}

export async function renameDeck(oldName, newName) {
  const trimmed = String(newName || '').trim();
  if (!trimmed) {
    throw new Error('Der neue Deckname darf nicht leer sein.');
  }
  if (trimmed === oldName) {
    return { renamed: false };
  }
  const db = await openDB();
  const existingTarget = await getDeck(trimmed);
  if (existingTarget) {
    throw new Error(`Ein Deck mit dem Namen "${trimmed}" existiert bereits.`);
  }
  const oldDeck = await getDeck(oldName);
  if (!oldDeck) {
    throw new Error('Das gewählte Deck wurde nicht gefunden.');
  }

  const allProgress = await getAllProgress();
  const credit = await getCredit();

  const tx = db.transaction(['decks', 'progress', 'meta'], 'readwrite');
  const deckStore = tx.objectStore('decks');
  const progStore = tx.objectStore('progress');
  const metaStore = tx.objectStore('meta');

  deckStore.delete(oldName);
  deckStore.put({
    ...oldDeck,
    deck: trimmed,
    updatedAt: Date.now()
  });

  // Fortschritt unter neuem Deckname + id umziehen
  for (const p of allProgress) {
    if (p.deck === oldName) {
      progStore.delete(p.key);
      const newKey = makeProgressKey(trimmed, p.cardId);
      progStore.put({
        ...p,
        key: newKey,
        deck: trimmed
      });
    }
  }

  // Heutige Guthaben-Kartenliste aktualisieren
  if (Array.isArray(credit.creditedCardsToday)) {
    const oldPrefix = `${oldName}::`;
    const newPrefix = `${trimmed}::`;
    credit.creditedCardsToday = credit.creditedCardsToday.map((k) =>
      k.startsWith(oldPrefix) ? newPrefix + k.slice(oldPrefix.length) : k
    );
    metaStore.put(credit);
  }

  await txDone(tx);
  return { renamed: true };
}

export async function deleteDeck(deckName) {
  const db = await openDB();
  const allProgress = await getAllProgress();
  const tx = db.transaction(['decks', 'progress'], 'readwrite');
  tx.objectStore('decks').delete(deckName);
  const progStore = tx.objectStore('progress');
  for (const p of allProgress) {
    if (p.deck === deckName) {
      progStore.delete(p.key);
    }
  }
  await txDone(tx);
}

export async function restoreSampleDeck() {
  return upsertDeck(SAMPLE_DECK);
}

export async function getAllProgress() {
  const db = await openDB();
  const tx = db.transaction('progress', 'readonly');
  return reqPromise(tx.objectStore('progress').getAll());
}

export async function getProgressMap() {
  const list = await getAllProgress();
  const map = new Map();
  for (const item of list) {
    map.set(item.key, item);
  }
  return map;
}

export async function putProgress(record) {
  const db = await openDB();
  const tx = db.transaction('progress', 'readwrite');
  tx.objectStore('progress').put(record);
  await txDone(tx);
}

export async function getMeta(id) {
  const db = await openDB();
  const tx = db.transaction('meta', 'readonly');
  return reqPromise(tx.objectStore('meta').get(id));
}

export async function putMeta(record) {
  const db = await openDB();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put(record);
  await txDone(tx);
}

export async function getSettings() {
  const saved = await getMeta('settings');
  return { ...DEFAULT_SETTINGS, ...(saved || {}) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const updated = { ...current, ...partial, id: 'settings' };
  await putMeta(updated);
  return updated;
}

export async function getCredit() {
  const saved = await getMeta('credit');
  return { ...createDefaultCredit(), ...(saved || {}) };
}

export async function saveCredit(creditObj) {
  const updated = { ...creditObj, id: 'credit' };
  await putMeta(updated);
  return updated;
}

export async function getStats() {
  const saved = await getMeta('stats');
  return { ...createDefaultStats(), ...(saved || {}) };
}

export async function saveStats(statsObj) {
  const updated = { ...statsObj, id: 'stats' };
  await putMeta(updated);
  return updated;
}

export async function exportFullBackup() {
  const db = await openDB();
  const tx = db.transaction(['decks', 'progress', 'meta'], 'readonly');
  const [decks, progress, meta] = await Promise.all([
    reqPromise(tx.objectStore('decks').getAll()),
    reqPromise(tx.objectStore('progress').getAll()),
    reqPromise(tx.objectStore('meta').getAll())
  ]);
  return {
    backupVersion: 1,
    app: 'LernFeed',
    exportedAt: new Date().toISOString(),
    decks,
    progress,
    meta
  };
}

export async function importFullBackup(backupObj) {
  const db = await openDB();
  const tx = db.transaction(['decks', 'progress', 'meta'], 'readwrite');
  const deckStore = tx.objectStore('decks');
  const progStore = tx.objectStore('progress');
  const metaStore = tx.objectStore('meta');

  deckStore.clear();
  progStore.clear();
  metaStore.clear();

  for (const d of backupObj.decks) {
    deckStore.put(d);
  }
  for (const p of backupObj.progress) {
    if (p && p.key) {
      progStore.put(p);
    }
  }
  const hasInit = backupObj.meta.some((m) => m && m.id === 'initialized');
  for (const m of backupObj.meta) {
    if (m && m.id) {
      metaStore.put(m);
    }
  }
  if (!hasInit) {
    metaStore.put({ id: 'initialized', value: true, createdAt: Date.now() });
  }
  await txDone(tx);
}
