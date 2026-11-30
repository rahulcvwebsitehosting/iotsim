import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = join(root, 'node_modules', '@horang-corp', 'avr-gcc-wasm');
const dest = join(root, 'public', 'avr');

if (!existsSync(pkg)) {
  console.warn('[iotsim] compiler package not installed yet; skipping asset copy.');
  process.exit(0);
}

for (const dir of ['assets', 'tools']) {
  if (!existsSync(join(pkg, dir))) {
    console.error(`[iotsim] missing ${dir} in ${pkg}`);
    process.exit(1);
  }
}

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
for (const dir of ['assets', 'tools']) {
  cpSync(join(pkg, dir), join(dest, dir), { recursive: true });
}

console.log('[iotsim] copied browser compiler assets to public/avr');
