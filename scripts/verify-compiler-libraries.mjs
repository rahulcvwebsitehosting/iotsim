#!/usr/bin/env node
/**
 * Compiles one tiny sketch per vendored Arduino library and reports the
 * resulting flash usage.
 *
 * The browser compiler lives in `public/avr`, so this script serves that
 * directory over HTTP and points the wasm toolchain at it. Run it after
 * changing anything under `vendor/arduino-libraries/`:
 *
 *   node scripts/copy-compiler-assets.mjs
 *   npm run verify:libraries
 *
 * Libraries marked `optional` are only reported: a failure there does not
 * fail the run, because they are conveniences rather than requirements.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFirmware, SENSOR } from '@horang-corp/avr-gcc-wasm/firmware-builder';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assetsRoot = join(root, 'public', 'avr');
const vendorRoot = join(root, 'vendor', 'arduino-libraries');
const VENDOR_CATALOG = JSON.parse(
  readFileSync(join(root, 'src', 'compiler', 'vendor-libraries.json'), 'utf8'),
);

/** The Uno application area. */
const FLASH_LIMIT = 32_256;

/**
 * The libraries that must work. `optional` libraries are reported but do not
 * fail the run.
 *
 * The source lists come from `src/compiler/vendor-libraries.json`, which is the
 * same catalogue the app uses, so the verification cannot drift away from the
 * unity build the browser performs.
 */
const CATALOG = [
  { name: 'LiquidCrystal', optional: false },
  { name: 'LiquidCrystal_I2C', optional: false },
  { name: 'Adafruit_NeoPixel', optional: false },
  { name: 'Keypad', optional: false },
  { name: 'Stepper', optional: false },
  { name: 'SoftwareSerial', optional: false },
  { name: 'EEPROM', optional: false },
  { name: 'IRremote', optional: true },
].map((entry) => {
  const library = VENDOR_CATALOG.find((item) => item.name === entry.name);
  if (!library) throw new Error(`No vendored catalogue entry for ${entry.name}`);
  return { ...entry, header: library.header, sources: library.sources };
});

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
    const href =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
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

/** Every `.cpp` of a vendored library, relative to its root. */
function librarySources(libraryDir) {
  const found = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), relativePath);
      else if (entry.name.endsWith('.cpp')) found.push(relativePath);
    }
  };
  walk(libraryDir, '');
  return found.sort();
}

/**
 * Checks that the catalogue and the vendored tree agree in both directions.
 *
 * A catalogue entry that points at a missing file silently produces a sketch
 * that compiles without the library implementation, and a vendored file that
 * is missing from the catalogue is silently dropped from the unity build.
 * Both bugs are invisible in the browser and only show up as a link error.
 */
function assertSourcesMatch(libraryName, sources) {
  const libraryDir = join(vendorRoot, libraryName);
  const missing = sources.filter(
    (source) => !existsSync(join(libraryDir, ...source.split('/'))),
  );
  if (missing.length > 0) {
    throw new Error(
      `${libraryName}: catalogue lists missing source${missing.length === 1 ? '' : 's'} ${missing.join(', ')}`,
    );
  }
  const unlisted = librarySources(libraryDir).filter(
    (source) => !sources.includes(source),
  );
  if (unlisted.length > 0) {
    throw new Error(
      `${libraryName}: vendored source${unlisted.length === 1 ? '' : 's'} ${unlisted.join(', ')} ${unlisted.length === 1 ? 'is' : 'are'} not in the catalogue`,
    );
  }
  const notCopied = sources.filter(
    (source) =>
      !existsSync(join(assetsRoot, 'assets', 'fs', 'arduino', 'core', ...source.split('/'))),
  );
  if (notCopied.length > 0) {
    throw new Error(
      `${libraryName}: ${notCopied.join(', ')} ${notCopied.length === 1 ? 'was' : 'were'} not copied into public/avr. Run "node scripts/copy-compiler-assets.mjs".`,
    );
  }
}

/** A sketch that mentions the library so the include is really pulled in. */
function sketchFor(name, header) {
  // Declarations live at namespace scope, calls live in `setup()`.
  const declarations =
    {
      LiquidCrystal: 'LiquidCrystal lcd(12, 11, 5, 4, 3, 2);\n',
      LiquidCrystal_I2C: 'LiquidCrystal_I2C lcd(0x27, 16, 2);\n',
      Adafruit_NeoPixel: 'Adafruit_NeoPixel strip(1, 1, NEO_GRB + NEO_KHZ800);\n',
      Keypad:
        "byte rowPins[4] = { 2, 3, 4, 5 };\nbyte colPins[4] = { 6, 7, 8, 9 };\nchar keymap[4][4] = { { '1', '2', '3', '4' }, { '5', '6', '7', '8' }, { '9', '0', '#', '*' }, { 'A', 'B', 'C', 'D' } };\nKeypad keypad(makeKeymap(keymap), rowPins, colPins, 4, 4);\n",      Stepper: 'Stepper stepper(200, 4, 6, 5, 7);\n',
      SoftwareSerial: 'SoftwareSerial link(8, 9);\n',
      EEPROM: '',
      IRremote: '',
    }[name] ?? '';
  const calls =
    {
      LiquidCrystal: '  lcd.begin(16, 2);\n  lcd.print("ok");\n',
      LiquidCrystal_I2C: '  lcd.init();\n  lcd.backlight();\n',
      Adafruit_NeoPixel: '  strip.begin();\n  strip.setPixelColor(0, 10, 20, 30);\n  strip.show();\n',
      Keypad: '  keypad.begin(makeKeymap(keymap));\n  keypad.getKey();\n',
      Stepper: '  stepper.step(1);\n',
      SoftwareSerial: '  link.begin(9600);\n  link.print("ok");\n',
      EEPROM: '  EEPROM.write(0, 42);\n  EEPROM.update(1, 7);\n  uint8_t value = EEPROM.read(0);\n  EEPROM[2] = 9;\n',
      IRremote: '  IrReceiver.begin(2);\n  if (IrReceiver.decode()) {\n    IrReceiver.resume();\n  }\n',
    }[name] ?? '';
  return `#include <${header}>\n${declarations}\nvoid setup() {\n  Serial.begin(9600);\n${calls}}\nvoid loop() {\n  delay(1000);\n}\n`;
}

/**
 * Wraps a sketch the same way the app does: the Arduino header, a `#line`
 * directive so diagnostics keep the user's line numbers, and the library
 * sources appended as a unity build.
 */
function wrapSketch(source, sources) {
  const unity = sources.map((file) => `#include <${file}>`).join('\n');
  const suffix = unity ? `\n${unity}\n` : '\n';
  return `#include <Arduino.h>\n#line 1 "sketch.ino"\n${source}${suffix}`;
}

async function main() {
  if (!existsSync(assetsRoot)) {
    console.error(
      '[iotsim] public/avr is missing. Run "node scripts/copy-compiler-assets.mjs" first.',
    );
    process.exit(1);
  }

  const restoreFetch = installDiskFetch();
  const base = 'http://iotsim.local/avr/';
  const failures = [];
  const optionalFailures = [];

  console.log('[iotsim] verifying the vendored Arduino libraries');
  console.log(`[iotsim] compiler assets: ${assetsRoot}\n`);

  try {
    for (const library of CATALOG) {
      const libraryDir = join(vendorRoot, library.name);
      if (!existsSync(libraryDir)) {
        console.log(`[iotsim] FAIL  ${library.name}: vendor directory is missing`);
        (library.optional ? optionalFailures : failures).push(library.name);
        continue;
      }

      const sources = library.sources;
      assertSourcesMatch(library.name, sources);
      const source = wrapSketch(sketchFor(library.name, library.header), sources);
      const started = Date.now();
      try {
        const result = await buildFirmware({
          source,
          sensors: [SENSOR.OLED, SENSOR.TOF],
          assetsBase: base,
        });
        const elapsed = Date.now() - started;
        const fits = result.fitsTarget && result.flashBytes <= FLASH_LIMIT;
        const tag = fits ? 'ok  ' : 'FAIL';
        console.log(
          `[iotsim] ${tag}  ${library.name.padEnd(20)} ${String(result.flashBytes).padStart(6)} / ${FLASH_LIMIT} B  (${sources.length} source${sources.length === 1 ? '' : 's'}, ${elapsed} ms)`,
        );
        if (!fits) {
          (library.optional ? optionalFailures : failures).push(library.name);
        }
      } catch (error) {
        const elapsed = Date.now() - started;
        const detail = error instanceof Error ? error.message : String(error);
        console.log(
          `[iotsim] FAIL  ${library.name.padEnd(20)} did not compile (${elapsed} ms)`,
        );
        console.log(
          detail
            .split('\n')
            .slice(0, 30)
            .map((line) => `          ${line}`)
            .join('\n'),
        );
        (library.optional ? optionalFailures : failures).push(library.name);
      }
    }
  } finally {
    restoreFetch();
  }

  if (optionalFailures.length > 0) {
    console.log(
      `\n[iotsim] optional libraries that did not build: ${optionalFailures.join(', ')}`,
    );
  }

  if (failures.length > 0) {
    console.error(`\n[iotsim] FAILED: ${failures.join(', ')}`);
    process.exit(1);
  }

  console.log('\n[iotsim] every required library compiles and fits in the Uno flash.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
