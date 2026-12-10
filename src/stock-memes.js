export async function loadStockCatalog(signal) {
  const response = await fetch('/stock-memes/catalog.json', { signal });
  if (!response.ok) throw new Error('Couldn’t load stock memes.');
  return response.json();
}

export async function loadStockImage(template, signal) {
  const response = await fetch(template.image, { signal });
  if (!response.ok) throw new Error('Couldn’t load the stock meme image.');
  const blob = await response.blob();
  return new File([blob], template.image.split('/').at(-1), { type: blob.type });
}
