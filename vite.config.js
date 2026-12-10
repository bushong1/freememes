import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { createImportMiddleware } from './server/import-media.js';

const stockRoot = new URL('./stock-memes/', import.meta.url);
const catalogPath = 'stock-memes/catalog.json';

function readStockMemes() {
  const memes = parse(readFileSync(new URL('stock-memes.yaml', stockRoot), 'utf8'))?.memes ?? [];
  if (!Array.isArray(memes)) throw new Error('stock-memes.yaml must contain a memes list.');
  return memes.map(meme => {
    if (typeof meme?.id !== 'string' || typeof meme.name !== 'string'
      || !/^images\/[\p{L}\p{N}_.-]+\.(?:png|jpe?g|gif|webp|avif)$/iu.test(meme.image)) {
      throw new Error('Each stock meme needs an ID, a name, and an image in stock-memes/images.');
    }
    return { ...meme, image: `/stock-memes/${meme.image}` };
  });
}

const stockMemes = () => ({
  name: 'freememes-stock-memes',
  configureServer(server) {
    server.middlewares.use(`/${catalogPath}`, (_req, res, next) => {
      try {
        const catalog = JSON.stringify(readStockMemes());
        res.setHeader('Content-Type', 'application/json');
        res.end(catalog);
      } catch (error) {
        next(error);
      }
    });
  },
  generateBundle() {
    const memes = readStockMemes();
    this.emitFile({ type: 'asset', fileName: catalogPath, source: JSON.stringify(memes) });
    for (const image of new Set(memes.map(meme => meme.image))) {
      const fileName = image.slice(1);
      const source = readFileSync(new URL(fileName.slice('stock-memes/'.length), stockRoot));
      this.emitFile({ type: 'asset', fileName, source });
    }
  },
});

const imports = () => ({
  name: 'freememes-imports',
  configureServer(server) { server.middlewares.use(createImportMiddleware()); },
  configurePreviewServer(server) { server.middlewares.use(createImportMiddleware()); },
});
export default defineConfig({ esbuild: { jsx: 'automatic' }, plugins: [imports(), stockMemes()] });
