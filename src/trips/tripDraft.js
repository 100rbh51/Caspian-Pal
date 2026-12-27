// A trip being written by a host who still has to verify their ID, kept on this device until it is
// published: the fields in localStorage and the chosen cover photo in IndexedDB.
const fieldsKey = (userId) => `caspian.trip-draft.${userId}`;
const DB_NAME = 'caspian-trip-draft';

const withCovers = (mode, run) => new Promise((resolve) => {
  try {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('covers');
    request.onerror = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('covers', mode);
      const operation = run(transaction.objectStore('covers'));
      transaction.oncomplete = () => { db.close(); resolve(operation.result ?? null); };
      transaction.onerror = transaction.onabort = () => { db.close(); resolve(null); };
    };
  } catch {
    resolve(null);
  }
});

export function readTripDraft(userId) {
  try {
    const draft = JSON.parse(localStorage.getItem(fieldsKey(userId)) || 'null');
    return draft?.form && Array.isArray(draft.stops) ? draft : null;
  } catch {
    return null;
  }
}

/** False when the device has no room or won't store it. */
export function writeTripDraft(userId, form, stops) {
  try {
    localStorage.setItem(fieldsKey(userId), JSON.stringify({ form, stops }));
    return true;
  } catch {
    return false;
  }
}

export const readDraftCover = (userId) => withCovers('readonly', (store) => store.get(userId));
export const writeDraftCover = (userId, file) => withCovers('readwrite', (store) => (file ? store.put(file, userId) : store.delete(userId)));

export function clearTripDraft(userId) {
  try {
    localStorage.removeItem(fieldsKey(userId));
  } catch {
    // Nothing stored, so nothing to remove.
  }
  void writeDraftCover(userId, null);
}
