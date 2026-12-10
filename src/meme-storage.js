const limits = { gif: 3, png: 10 };

export function recentMemes(memes) {
  const remaining = { ...limits };
  const unique = [...new Map(memes.map(meme => [meme.id, meme])).values()];
  unique.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
  return unique.filter(meme => remaining[meme.format]-- > 0);
}

async function withMemes(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('freememes', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('memes', { keyPath: ['createdAt', 'id'] });
      store.createIndex('format', 'format');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('memes', mode);
      const request = operation(transaction.objectStore('memes'));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export function loadMemes() {
  return withMemes('readonly', store => store.getAll());
}

export function saveMeme(meme) {
  return withMemes('readwrite', store => {
    store.put(meme);
    let remaining = limits[meme.format];
    const request = store.index('format').openKeyCursor(meme.format, 'prev');
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (remaining-- <= 0) store.delete(cursor.primaryKey);
      cursor.continue();
    };
  });
}
