// Local persistence for the web app.
//
// The bookmarklet ran on a data: URL, where browsers block localStorage and
// IndexedDB, so it squeezed notes into the URL hash and window.name. On a real
// origin we can use IndexedDB, which survives restarts. We also ask the browser
// to mark the storage as persistent so it isn't evicted under disk pressure.

const DB_NAME = 'notes';
const STORE = 'kv';
const KEY = 'snapshot';
const CHANNEL = 'notes-sync';

let dbPromise = null;

function openDb() {
    if (!dbPromise) {
        dbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => req.result.createObjectStore(STORE);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }
    return dbPromise;
}

function tx(mode, fn) {
    return openDb().then((db) => new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const result = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
    }));
}

export function readSnapshot() {
    return tx('readonly', (store) => store.get(KEY)).then((value) => {
        if (!value) return null;
        const snapshot = typeof value === 'string' ? JSON.parse(value) : value;
        return snapshot && Array.isArray(snapshot.entries) ? snapshot : null;
    });
}

const channel = 'BroadcastChannel' in window ? new BroadcastChannel(CHANNEL) : null;

export function writeSnapshot(snapshot) {
    // Stored as a JSON string so the record is exactly what Back up exports.
    return tx('readwrite', (store) => store.put(JSON.stringify(snapshot), KEY)).then(() => {
        if (channel) channel.postMessage({ savedAt: snapshot.savedAt });
    });
}

// Called when another tab saves. The app decides whether to reload.
export function onRemoteSave(cb) {
    if (channel) channel.onmessage = (e) => cb(e.data && e.data.savedAt);
}

export function requestPersistence() {
    if (navigator.storage && navigator.storage.persist) {
        return navigator.storage.persisted().then((already) => already || navigator.storage.persist()).catch(() => false);
    }
    return Promise.resolve(false);
}
