// Reel drafts, kept on this device only (IndexedDB), per account: the picked video, its cover,
// trim points and the details typed so far. Nothing is uploaded until the Reel is posted.

const DB_NAME = 'caspian-reel-drafts';
const STORE = 'drafts';
export const MAX_DRAFTS = 10;

const unavailable = () => new Error('Drafts are not available on this device.');

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(unavailable());
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('user', 'userId', { unique: false });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || unavailable());
    request.onblocked = () => reject(unavailable());
  });
}

async function run(mode, work) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let result;
      Promise.resolve(work(store)).then((value) => { result = value; }, reject);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('The draft could not be saved.'));
    });
  } finally {
    db.close();
  }
}

const asPromise = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** Drafts of one account, newest first. */
export async function listDrafts(userId) {
  if (!userId) return [];
  const rows = await run('readonly', (store) => asPromise(store.index('user').getAll(userId)));
  return (rows || []).sort((a, b) => b.updatedAt - a.updatedAt);
}

export const getDraft = (id) => run('readonly', (store) => asPromise(store.get(id)));

/** Saves a new draft or updates one. Keeps at most MAX_DRAFTS per account. */
export async function saveDraft(draft) {
  if (!draft?.userId || !draft.video) throw new Error('Choose a video before saving a draft.');
  const existing = await listDrafts(draft.userId);
  if (!existing.some((item) => item.id === draft.id) && existing.length >= MAX_DRAFTS) {
    throw new Error(`You can keep up to ${MAX_DRAFTS} drafts. Delete one in Creator studio to save this one.`);
  }
  const row = { ...draft, updatedAt: Date.now(), createdAt: draft.createdAt || Date.now() };
  try {
    await run('readwrite', (store) => asPromise(store.put(row)));
  } catch (error) {
    if (error?.name === 'QuotaExceededError') throw new Error('Your phone is out of space for drafts. Free some space or delete a draft.');
    throw error;
  }
  return row;
}

export const deleteDraft = (id) => run('readwrite', (store) => asPromise(store.delete(id)));

export const newDraftId = () => `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
