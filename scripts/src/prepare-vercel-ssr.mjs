import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const publicIndexPath = path.join(rootDir, 'artifacts', 'panchabindu', 'dist', 'public', 'index.html');
const apiIndexPath = path.join(rootDir, 'artifacts', 'api-server', 'dist', 'index.html');

if (!fs.existsSync(publicIndexPath)) {
  console.error(`Missing frontend build output at ${publicIndexPath}`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(apiIndexPath), { recursive: true });
fs.copyFileSync(publicIndexPath, apiIndexPath);
// Remove index.html from the static outputDirectory on Vercel so CDN static checks
// never bypass dynamic brand SSR HTML injection via /api/__metadata/__html.
fs.rmSync(publicIndexPath, { force: true });
console.log(`Prepared Vercel SSR shell template at ${apiIndexPath}`);
