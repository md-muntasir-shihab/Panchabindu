import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const webDistDir = path.join(rootDir, 'artifacts', 'panchabindu', 'dist', 'public');
const apiAppBundle = path.join(rootDir, 'artifacts', 'api-server', 'dist', 'app.mjs');
const rootDistDir = path.join(rootDir, 'dist');

if (!fs.existsSync(path.join(webDistDir, 'index.html'))) {
  console.error(`Missing frontend build output at ${path.join(webDistDir, 'index.html')}`);
  process.exit(1);
}

if (!fs.existsSync(apiAppBundle)) {
  console.error(`Missing API server build output at ${apiAppBundle}`);
  process.exit(1);
}

fs.rmSync(rootDistDir, { recursive: true, force: true });
fs.mkdirSync(rootDistDir, { recursive: true });
fs.cpSync(webDistDir, rootDistDir, { recursive: true });

const stagedIndex = path.join(rootDistDir, 'index.html');
const stat = fs.statSync(stagedIndex);
if (!stat.isFile() || stat.size === 0) {
  console.error(`Staged dist/index.html is missing or empty at ${stagedIndex}`);
  process.exit(1);
}

const entries = fs.readdirSync(rootDistDir);
console.log(`Staged ${entries.length} build artifact entries into ${rootDistDir}`);
