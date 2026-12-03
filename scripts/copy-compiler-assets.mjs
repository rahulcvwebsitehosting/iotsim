import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = join(root, 'node_modules', '@horang-corp', 'avr-gcc-wasm');
const dest = join(root, 'public', 'avr');
const vendorLibraries = join(root, 'vendor', 'arduino-libraries');

/** Virtual directory the compiler adds with `-I /arduino/core`. */
const CORE_PREFIX = '/arduino/core';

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

/**
 * Collects every compilable source file of a vendored library, relative to
 * the library root. Paths use forward slashes so they can be used as
 * virtual paths inside the wasm filesystem.
 */
function collectLibrarySources(libraryDir, prefix = '') {
  const found = [];
  for (const entry of readdirSync(libraryDir, { withFileTypes: true })) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      found.push(...collectLibrarySources(join(libraryDir, entry.name), relativePath));
    } else if (/\.(h|cpp)$/i.test(entry.name)) {
      found.push(relativePath);
    }
  }
  return found;
}

const manifestPath = join(dest, 'assets', 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const headerFiles = Array.isArray(manifest.headerFiles) ? [...manifest.headerFiles] : [];
const knownHeaderFiles = new Set(headerFiles);

const coreDir = join(dest, 'assets', 'fs', 'arduino', 'core');
const vendoredHeaderFiles = [];

if (existsSync(vendorLibraries)) {
  mkdirSync(coreDir, { recursive: true });
  for (const entry of readdirSync(vendorLibraries, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const libraryDir = join(vendorLibraries, entry.name);
    for (const relativePath of collectLibrarySources(libraryDir)) {
      const segments = relativePath.split('/');
      const target = join(coreDir, ...segments);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(join(libraryDir, ...segments), target);

      const virtualPath = `${CORE_PREFIX}/${relativePath}`;
      if (!knownHeaderFiles.has(virtualPath)) {
        knownHeaderFiles.add(virtualPath);
        vendoredHeaderFiles.push(virtualPath);
      }
    }
  }
}

// Keep the vendored entries next to the other core headers instead of
// appending them behind the whole sysroot list.
if (vendoredHeaderFiles.length > 0) {
  let insertAt = 0;
  for (let index = 0; index < headerFiles.length; index += 1) {
    if (headerFiles[index].startsWith(`${CORE_PREFIX}/`)) insertAt = index + 1;
  }
  headerFiles.splice(insertAt, 0, ...vendoredHeaderFiles.sort());
}

manifest.headerFiles = headerFiles;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(
  `[iotsim] copied browser compiler assets to public/avr (${vendoredHeaderFiles.length} vendored library files)`,
);
