#!/usr/bin/env node
/**
 * Compiles every sample sketch in `src/model/samples.ts` with the same
 * wasm toolchain the browser uses, so a broken sample fails here instead of
 * on the bench.
 *
 *   node scripts/verify-samples.mjs            # every sample
 *   node scripts/verify-samples.mjs lcd        # only samples matching "lcd"
 *   VERBOSE=1 node scripts/verify-samples.mjs  # print the flash size of each
 *
 * The sample module is TypeScript, so it is bundled with the esbuild that
 * ships with Vite before being imported.
 */

import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { buildFirmware, SENSOR } from '@horang-corp/avr-gcc-wasm/firmware-builder';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assetsRoot = join(root, 'public', 'avr');

/** The Uno application area. */
const FLASH_LIMIT = 32_256;

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.map': 'application/json',
  '.txt': 'text/plain',
  '.bin': 'application/octet-stream',
};

/**
 * The compiler asks for every header of the manifest in one burst of more
 * than five hundred parallel requests. Over a socket that overflows the
 * listen backlog, so the assets are served straight from disk instead.
 */
function installDiskFetch() {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, 'http://iotsim.local');
    if (!url.pathname.startsWith('/avr/')) return original(input, init);
    const relativePath = url.pathname.slice('/avr/'.length);
    const filePath = join(assetsRoot, relativePath);
    if (!filePath.startsWith(assetsRoot) || !existsSync(filePath)) {
      return new Response('not found', { status: 404 });
    }
    const body = readFileSync(filePath);
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream',
        'Content-Length': String(body.length),
      },
    });
  };
  return () => {
    globalThis.fetch = original;
  };
}

/**
 * Bundles the sample catalogue and the library detection logic so that the
 * Node script sees exactly the same unity build the browser performs.
 */
async function loadCatalogue() {
  const tempDir = mkdtempSync(join(tmpdir(), 'iotsim-samples-'));
  const outfile = join(tempDir, 'catalogue.mjs');
  const entry = join(tempDir, 'entry.ts');
  const samplesPath = join(root, 'src', 'model', 'samples.ts').replace(/\\/g, '/');
  const librariesPath = join(root, 'src', 'compiler', 'libraries.ts').replace(/\\/g, '/');
  writeFileSync(
    entry,
    `export { SAMPLES } from '${samplesPath}';\nexport { detectLibraries, unityIncludes } from '${librariesPath}';\n`,
  );
  try {
    await build({
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      outfile,
      logLevel: 'silent',
    });
    return await import(`file://${outfile.replace(/\\/g, '/')}`);
  } finally {
    setTimeout(() => rmSync(tempDir, { recursive: true, force: true }), 5000).unref?.();
  }
}

async function main() {
  if (!existsSync(assetsRoot)) {
    console.error('[iotsim] public/avr is missing. Run "node scripts/copy-compiler-assets.mjs" first.');
    process.exit(1);
  }

  const catalogue = await loadCatalogue();
  const { SAMPLES, detectLibraries, unityIncludes } = catalogue;
  if (!Array.isArray(SAMPLES) || SAMPLES.length === 0) {
    console.error('[iotsim] no samples found in src/model/samples.ts');
    process.exit(1);
  }

  const filter = process.argv[2];
  const limit = Number(process.argv[3] ?? Number.POSITIVE_INFINITY);
  const selected = SAMPLES.filter(
    (sample) =>
      !filter ||
      sample.id.includes(filter) ||
      sample.name.toLowerCase().includes(filter.toLowerCase()) ||
      sample.partType.includes(filter),
  );

  console.log(`[iotsim] verifying ${selected.length} of ${SAMPLES.length} sample sketches`);
  const restoreFetch = installDiskFetch();
  const failures = [];
  let verified = 0;
  let widest = 0;

  try {
    for (const sample of selected.slice(0, limit)) {
      widest = Math.max(widest, sample.name.length);
      const sketch = sample.create().sketch;
      const unity = unityIncludes(detectLibraries(sketch));
      const source = `#include <Arduino.h>\n#line 1 "sketch.ino"\n${sketch}${unity ? `\n${unity}\n` : '\n'}`;
      const started = Date.now();
      try {
        const result = await buildFirmware({
          source,
          sensors: [SENSOR.OLED, SENSOR.TOF],
          assetsBase: 'http://iotsim.local/avr/',
        });
        const elapsed = Date.now() - started;
        const fits = result.fitsTarget && result.flashBytes <= FLASH_LIMIT;
        if (!fits) {
          failures.push(`${sample.id}: ${result.flashBytes} B (over ${FLASH_LIMIT} B)`);
          console.log(`[iotsim] FAIL  ${sample.name.padEnd(widest)} ${result.flashBytes} B`);
        } else if (process.env.VERBOSE) {
          console.log(`[iotsim] ok    ${sample.name.padEnd(widest)} ${result.flashBytes} B (${elapsed} ms)`);
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push(`${sample.id}: ${detail.split('\n')[0]}`);
        console.log(`[iotsim] FAIL  ${sample.name.padEnd(widest)} did not compile`);
        console.log(
          detail
            .split('\n')
            .slice(0, 12)
            .map((line) => `          ${line}`)
            .join('\n'),
        );
      }
      verified += 1;
    }
  } finally {
    restoreFetch();
  }

  console.log(`\n[iotsim] checked ${verified} sketches`);
  if (failures.length > 0) {
    console.error(`[iotsim] FAILED: ${failures.length}`);
    for (const failure of failures) console.error(`  ${failure}`);
    process.exit(1);
  }
  console.log('[iotsim] every sample sketch compiles and fits in the Uno flash.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
