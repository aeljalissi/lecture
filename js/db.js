/* Stockage local des livres (IndexedDB) */
const DB = (() => {
  const NAME = 'lecture-db';
  const VERSION = 1;
  let dbp;
  let queue = Promise.resolve();

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      Promise.resolve(fn(s)).then(r => { result = r; });
      t.oncomplete = () => resolve(result && result.result !== undefined ? result.result : result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  return {
    allBooks: () => tx('books', 'readonly', s => s.getAll()),
    getBook: id => tx('books', 'readonly', s => s.get(id)),
    putBook: book => tx('books', 'readwrite', s => { s.put(book); }),
    getFile: id => tx('files', 'readonly', s => s.get(id)),
    putFile: (id, data) => tx('files', 'readwrite', s => { s.put(data, id); }),
    async deleteBook(id) {
      await tx('books', 'readwrite', s => { s.delete(id); });
      await tx('files', 'readwrite', s => { s.delete(id); });
    },
    /* Les mises à jour partielles sont mises en file pour ne jamais s'écraser entre elles */
    patchBook(id, patch) {
      queue = queue.catch(() => {}).then(async () => {
        const b = await this.getBook(id);
        if (!b) return;
        Object.assign(b, patch);
        await this.putBook(b);
        return b;
      });
      return queue;
    }
  };
})();
