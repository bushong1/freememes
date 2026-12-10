import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMap, isSeq, parseDocument } from 'yaml';
import { detectImageType, validateMediaSize } from '../src/media-source.js';

const directory = fileURLToPath(new URL('.', import.meta.url));
const imgflip = 'https://imgflip.com';
const hosts = new Set(['imgflip.com', 'www.imgflip.com', 'i.imgflip.com']);
const usage = 'Usage: stock-memes/copy-imgflip.sh <Imgflip template, generator, or post URL>';

function imgflipUrl(value, base) {
  const url = new URL(value, base);
  if (!hosts.has(url.hostname) || !['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password) {
    throw new Error('Use a public Imgflip URL.');
  }
  url.protocol = 'https:';
  return url;
}

async function download(url) {
  for (let redirects = 0; redirects < 5; redirects++) {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
      await response.body?.cancel();
      url = imgflipUrl(response.headers.get('location'), url);
    } else if (response.ok) {
      return response;
    } else {
      await response.body?.cancel();
      throw new Error(`Imgflip returned HTTP ${response.status} for ${url}.`);
    }
  }
  throw new Error('Imgflip redirected too many times.');
}

async function templateKey(input) {
  const url = imgflipUrl(input);
  const [section, key] = url.pathname.split('/').filter(Boolean);
  if (section === 'memetemplate' && /^\d+$/.test(key || '')) return key;
  if (['memegenerator', 'meme'].includes(section) && key) return decodeURIComponent(key);
  const staticImage = url.pathname.match(/^\/s\/meme\/([^/]+)\.[a-z0-9]+$/i);
  if (staticImage) return decodeURIComponent(staticImage[1]);
  if (section === 'i' && key) {
    const html = await (await download(new URL(`/i/${encodeURIComponent(key)}`, imgflip))).text();
    const captionLink = [...html.matchAll(/<a\b[^>]*>/gi)].map(([tag]) => tag).find(tag =>
      /\bclass\s*=\s*["'][^"']*\brecaption-left\b[^"']*["']/i.test(tag)
      && /\bhref\s*=\s*["']\/memegenerator\//i.test(tag));
    const path = captionLink?.match(/\bhref\s*=\s*["']\/memegenerator\/([^?#"'\/]+)/i)?.[1];
    if (path) return decodeURIComponent(path);
    throw new Error('This post does not expose a blank template. Try its Imgflip template or generator link.');
  }
  throw new Error(usage);
}

async function getTemplate(key) {
  const source = new URL(`/memegenerator/${encodeURIComponent(key)}`, imgflip);
  const html = await (await download(source)).text();
  const data = html.match(/\bmemes\s*=\s*([\[{][\s\S]*?[\]}]);\s*sfw\s*=/)?.[1];
  if (!data) throw new Error('Could not read template data on the Imgflip generator page.');
  const template = Object.values(JSON.parse(data)).find(meme =>
    String(meme.id) === key || meme.url_name?.toLowerCase() === key.toLowerCase());
  if (!template || !Number.isSafeInteger(template.id) || template.id <= 0
    || !template.name || !Number.isInteger(template.w) || template.w <= 0
    || !Number.isInteger(template.h) || template.h <= 0 || !/^[a-z0-9]+$/i.test(template.file_type)) {
    throw new Error('Could not find the requested public template in the Imgflip generator data.');
  }
  if (Number(template.private)) throw new Error('This Imgflip template is private.');
  return template;
}

function textBoxes(template) {
  let settings = template.default_settings;
  if (typeof settings === 'string') {
    try { settings = JSON.parse(settings); }
    catch { return []; }
  }
  if (!Array.isArray(settings)) return [];

  return settings.filter(box => box && (!box.type || box.type === 'text')
    && [box.x, box.y, box.w, box.h].every(Number.isFinite) && box.w > 0 && box.h > 0).map(box => ({
    text: '',
    x: (box.x + box.w / 2) / template.w,
    y: (box.y + box.h / 2) / template.h,
    width: box.w / template.w,
    height: box.h / template.h,
    ...(Number.isFinite(box.rotation) ? { rotation: ((box.rotation % 360 + 540) % 360) - 180 } : {}),
    ...(['left', 'center', 'right'].includes(box.text_align) ? { align: box.text_align } : {}),
    ...(['top', 'middle', 'bottom'].includes(box.vertical_align) ? { verticalAlign: box.vertical_align } : {}),
  }));
}

function saveTemplate(entry, image) {
  const manifest = join(directory, 'stock-memes.yaml');
  const lock = join(directory, '.copy-imgflip.lock');
  try {
    mkdirSync(lock);
  } catch (error) {
    if (error.code === 'EEXIST') {
      throw new Error('Another import holds stock-memes/.copy-imgflip.lock. Retry after it exits.');
    }
    throw error;
  }
  try {
    const doc = parseDocument(readFileSync(manifest, 'utf8'));
    if (doc.errors.length) throw doc.errors[0];
    if (doc.contents == null) doc.set('memes', []);
    const entries = doc.get('memes', true);
    if (!isMap(doc.contents) || !isSeq(entries)) throw new Error('stock-memes.yaml must contain a memes list.');
    const existing = entries.items.find(item => isMap(item) && item.get('id') === entry.id);
    if (existing?.get('name') === entry.name) return false;
    const destination = join(directory, entry.image);
    if (existing || existsSync(destination)) throw new Error(`The name “${entry.name}” conflicts with an existing stock meme (${entry.id}).`);
    entries.add(entry);

    mkdirSync(join(directory, 'images'), { recursive: true });
    const tempImage = join(lock, 'image');
    const tempManifest = join(lock, 'manifest.yaml');
    writeFileSync(tempImage, image);
    writeFileSync(tempManifest, String(doc));
    renameSync(tempImage, destination);
    renameSync(tempManifest, manifest);
    return true;
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

async function main([input, ...rest]) {
  if (input === '--help' || input === '-h') {
    console.log(usage);
    return;
  }
  if (!input || rest.length) throw new Error(usage);
  const template = await getTemplate(await templateKey(input));
  const id = template.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  if (!id) throw new Error('The template name does not contain letters or numbers.');
  const key = template.url_name || String(template.id);
  const imageUrl = template.url_name
    ? new URL(`/s/meme/${encodeURIComponent(key)}.${template.file_type}`, imgflip)
    : new URL(`https://i.imgflip.com/${template.id.toString(36)}.${template.file_type}`);
  const bytes = new Uint8Array(await (await download(imageUrl)).arrayBuffer());
  const detected = detectImageType(bytes);
  if (!detected) throw new Error('Imgflip did not return a supported background image.');
  validateMediaSize(bytes.length, detected.format);
  const extension = detected.format === 'jpeg' ? 'jpg' : detected.format;
  const entry = {
    id, name: template.name,
    image: `images/${id}.${extension}`, width: template.w, height: template.h,
    textBoxes: textBoxes(template),
  };
  if (saveTemplate(entry, bytes)) {
    console.log(`Imported ${entry.name} to ${entry.image}.`);
    console.log(entry.textBoxes.length ? `Imported ${entry.textBoxes.length} text box placement(s).` : 'No text box placements found. Add them under textBoxes in stock-memes.yaml.');
  } else {
    console.log(`${entry.name} is already in stock-memes.yaml. Kept the existing entry and image.`);
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(`copy-imgflip: ${error.message}${error.cause?.code ? ` (${error.cause.code})` : ''}`);
  process.exitCode = 1;
});
