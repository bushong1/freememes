import React, { useEffect, useState } from 'react';

const PAGE_SIZE = 10;

export default function StockMemes({ loading, onOpen }) {
  const [memes, setMemes] = useState(null);
  const [error, setError] = useState(false);
  const [page, setPage] = useState(1);
  const pageCount = Math.ceil((memes?.length ?? 0) / PAGE_SIZE);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/stock-memes/catalog.json', { signal: controller.signal });
        if (!response.ok) throw new Error('Could not load templates.');
        const catalog = await response.json();
        if (!controller.signal.aborted) setMemes(catalog);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    load();
    return () => controller.abort();
  }, []);

  return <section id="stock-memes" className="stock-memes" aria-labelledby="stock-memes-title">
    <h1 id="stock-memes-title">Stock memes</h1>
    {pageCount > 1 && <nav className="stock-meme-pagination" aria-label="Stock meme pagination">
      <button type="button" className="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span aria-live="polite">Page {page} of {pageCount}</span>
      <button type="button" className="button" disabled={page === pageCount} onClick={() => setPage(page + 1)}>Next</button>
    </nav>}
    {error ? <p role="alert">Couldn’t load stock memes. Reopen the tab to try again.</p>
      : !memes ? <p role="status">Loading stock memes…</p>
      : memes.length === 0 ? <p>No stock memes available.</p>
      : <div className="stock-meme-grid">
        {memes.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(meme => <button type="button" key={meme.id} disabled={loading} onClick={() => onOpen(meme)}>
          <img src={meme.image} alt="" loading="lazy" />
          <span>{meme.name}</span>
        </button>)}
      </div>}
  </section>;
}
