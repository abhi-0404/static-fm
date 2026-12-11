// Fails when a long dash (U+2013 en dash, U+2014 em dash) appears anywhere in the checked folders and files.
// Usage: node scripts/check-dashes.mjs
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const root = process.cwd();
const targets = ['src', 'server', 'tests', 'docs', 'README.md', 'AI_LEDGER.md'];
const skipDirs = new Set(['node_modules', 'dist', '.git', 'test-results', '.wrangler']);
const textExt = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.md', '.css', '.html', '.txt', '.toml', '.yml', '.yaml', '']);
const DASHES = /[–—]/;

const hits = [];

function scan(path) {
  let st;
  try {
    st = statSync(path);
  } catch {
    return;
  }
  if (st.isDirectory()) {
    for (const name of readdirSync(path)) if (!skipDirs.has(name)) scan(join(path, name));
    return;
  }
  if (!textExt.has(extname(path).toLowerCase())) return;
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    if (DASHES.test(line)) hits.push(`${relative(root, path).replace(/\\/g, '/')}:${i + 1}: ${line.trim().slice(0, 100)}`);
  });
}

for (const t of targets) scan(join(root, t));

if (hits.length > 0) {
  console.error(`Found ${hits.length} long dash line(s) (U+2013 / U+2014). Use a comma, colon, hyphen or a new sentence:`);
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}
console.log('check-dashes: no en or em dashes found.');
