// Renders demo/deck/deck.html to demo/STATIC-FM-deck.pdf and, with --preview, one PNG per slide into demo/deck/preview/.
// Usage: node scripts/render-deck.mjs [--preview]
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const deckHtml = resolve('demo/deck/deck.html');
const pdfOut = resolve('demo/STATIC-FM-deck.pdf');
const previewDir = resolve('demo/deck/preview');
const preview = process.argv.includes('--preview');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(pathToFileURL(deckHtml).href, { waitUntil: 'load' });
  await page.evaluate(() => Promise.all([...document.images].map((img) => (img.complete ? null : img.decode().catch(() => null)))));

  if (preview) {
    mkdirSync(previewDir, { recursive: true });
    const slides = await page.$$('section.slide');
    for (let i = 0; i < slides.length; i += 1) {
      const file = resolve(previewDir, `slide-${String(i + 1).padStart(2, '0')}.png`);
      await slides[i].screenshot({ path: file });
    }
    console.log(`Slides: ${slides.length}, previews in ${previewDir}`);
  }

  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: pdfOut, printBackground: true, preferCSSPageSize: true });
  console.log(`PDF written: ${pdfOut}`);
} finally {
  await browser.close();
}
