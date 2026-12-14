// IndexedDB 래퍼: kv(프로젝트·설정), media(장면 파일), sfxlib(효과음 보관함), fonts(글꼴 보관함)
const STORES = ['kv', 'media', 'sfxlib', 'fonts'];
let dbp = null;
function open() {
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('shorts-editor', 1);
    r.onupgradeneeded = () => { const d = r.result; for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}
function req(store, mode, fn) {
  return open().then(d => new Promise((res, rej) => {
    const tx = d.transaction(store, mode); const st = tx.objectStore(store);
    const r = fn(st);
    tx.oncomplete = () => res(r && 'result' in r ? r.result : undefined);
    tx.onerror = () => rej(tx.error);
  }));
}
export const get = (s, k) => req(s, 'readonly', st => st.get(k));
export const put = (s, k, v) => req(s, 'readwrite', st => st.put(v, k));
export const del = (s, k) => req(s, 'readwrite', st => st.delete(k));
export const clear = s => req(s, 'readwrite', st => st.clear());
export const keys = s => req(s, 'readonly', st => st.getAllKeys());
export async function all(s) {
  const d = await open();
  return new Promise((res, rej) => {
    const out = []; const tx = d.transaction(s, 'readonly');
    tx.objectStore(s).openCursor().onsuccess = e => { const c = e.target.result; if (c) { out.push({ key: c.key, value: c.value }); c.continue(); } };
    tx.oncomplete = () => res(out); tx.onerror = () => rej(tx.error);
  });
}
