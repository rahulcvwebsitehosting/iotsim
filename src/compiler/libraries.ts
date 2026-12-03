/**
 * Detection and unity wiring for the Arduino libraries that are vendored
 * into the browser compiler (see `vendor/arduino-libraries/README.md`).
 *
 * The compiler builds a single translation unit, so a library is pulled in
 * by appending `#include <Library.cpp>` to the wrapped sketch. The include is
 * appended *after* the user source so that `#line 1 "sketch.ino"` keeps the
 * user's diagnostics mapped to their own line numbers.
 *
 * This module is dependency free on purpose: it is imported by the browser
 * bundle and by the unit tests without pulling in Node APIs.
 */

import vendorLibraryCatalog from './vendor-libraries.json';

/** A library that can be compiled into the sketch. */
export interface VendoredLibrary {
  /** Name used in the catalog and in `unityIncludes()`. */
  name: string;
  /** Header that a sketch has to mention to pull the library in. */
  header: string;
  /**
   * Source files that are appended to the unity translation unit. Most
   * libraries need exactly one file; `IRremote` is split into one file per
   * protocol upstream and therefore needs several.
   */
  sources: string[];
}

/**
 * Libraries that ship with the compiler as prebuilt object files. Their
 * headers are always available, but their sources must never be compiled
 * again - that would produce duplicate symbols at link time.
 */
export const PREBUILT_LIBRARY_HEADERS: readonly string[] = [
  'Servo.h',
  'DHT.h',
  'DHT_U.h',
  'Wire.h',
  'SPI.h',
  'Firmata.h',
  'Adafruit_SSD1306.h',
  'Adafruit_GFX.h',
  'Adafruit_GrayOLED.h',
  'Adafruit_SPITFT.h',
  'Adafruit_BusIO.h',
  'Adafruit_BusIO_Register.h',
  'Adafruit_GenericDevice.h',
  'Adafruit_I2CDevice.h',
  'Adafruit_I2CRegister.h',
  'Adafruit_SPIDevice.h',
  'Adafruit_Sensor.h',
  'VL53L0X.h',
  'Adafruit_BMP085.h',
];

/**
 * The vendored libraries. The order defines the order of the generated
 * unity includes, which keeps the compiler output deterministic.
 *
 * The catalogue itself lives in `vendor-libraries.json` so that the browser
 * bundle, the unit tests and `scripts/verify-compiler-libraries.mjs` all
 * agree on which source files belong to which library.
 */
export const VENDORED_LIBRARIES: readonly VendoredLibrary[] =
  vendorLibraryCatalog as readonly VendoredLibrary[];

const LIBRARY_BY_HEADER = new Map<string, VendoredLibrary>(
  VENDORED_LIBRARIES.map((library) => [library.header, library]),
);

const PREBUILT_HEADERS = new Set(PREBUILT_LIBRARY_HEADERS);

/**
 * Reads one logical preprocessor directive (honouring backslash line
 * continuations) starting at `start`.
 */
function readDirective(source: string, start: number): { text: string; end: number } {
  let index = start;
  let text = '';

  while (index <= source.length) {
    let lineEnd = source.indexOf('\n', index);
    if (lineEnd === -1) lineEnd = source.length;
    const line = source.slice(index, lineEnd).replace(/\r$/, '');
    text += `${line}\n`;
    if (line.endsWith('\\')) {
      index = lineEnd + 1;
      if (index > source.length) break;
      continue;
    }
    return { text, end: lineEnd };
  }

  return { text, end: source.length };
}

const INCLUDE_DIRECTIVE_RE = /^#[ \t]*include[ \t]*[<"]([^>"']+)[>"]/;

/**
 * Collects the header names of every `#include` directive in `source`.
 *
 * The scanner skips comments and string literals, so a commented out
 * `#include <LiquidCrystal.h>` never triggers a library. Only directives
 * whose `#` is the first token on a line are considered, matching the C
 * preprocessor rules.
 */
export function scanIncludedHeaders(source: string): string[] {
  const headers: string[] = [];
  let index = 0;
  let atLineStart = true;

  while (index < source.length) {
    const char = source[index];

    if (char === '/' && source[index + 1] === '/') {
      while (index < source.length && source[index] !== '\n') index += 1;
      continue;
    }

    if (char === '/' && source[index + 1] === '*') {
      index += 2;
      while (
        index < source.length &&
        !(source[index] === '*' && source[index + 1] === '/')
      ) {
        if (source[index] === '\n') atLineStart = true;
        index += 1;
      }
      index += 2;
      continue;
    }

    if (char === '"' || char === "'") {
      const quote = char;
      index += 1;
      while (index < source.length && source[index] !== quote) {
        if (source[index] === '\\') index += 1;
        else if (source[index] === '\n') atLineStart = true;
        index += 1;
      }
      index += 1;
      atLineStart = false;
      continue;
    }

    if (char === '\n') {
      atLineStart = true;
      index += 1;
      continue;
    }

    if (char === ' ' || char === '\t' || char === '\r') {
      index += 1;
      continue;
    }

    if (char === '#' && atLineStart) {
      const directive = readDirective(source, index);
      const normalized = directive.text.replace(/\\\r?\n/g, ' ').replace(/\r?\n/g, ' ');
      const match = INCLUDE_DIRECTIVE_RE.exec(normalized.trim());
      if (match) headers.push(match[1]);
      index = directive.end;
      atLineStart = false;
      continue;
    }

    atLineStart = false;
    index += 1;
  }

  return headers;
}

/**
 * Returns the names of the vendored libraries that `source` asks for.
 *
 * Unknown headers and headers of libraries that ship as prebuilt object
 * files are ignored. The result is free of duplicates and follows the
 * catalog order of `VENDORED_LIBRARIES`.
 */
export function detectLibraries(source: string): string[] {
  const requested = new Set<string>();

  for (const header of scanIncludedHeaders(source)) {
    if (PREBUILT_HEADERS.has(header)) continue;
    const library = LIBRARY_BY_HEADER.get(header);
    if (library) requested.add(library.name);
  }

  return VENDORED_LIBRARIES.filter((library) => requested.has(library.name)).map(
    (library) => library.name,
  );
}

/**
 * Builds the unity includes for the given library names.
 *
 * Unknown names are ignored and every source file is emitted at most once.
 * The returned string is empty when no library was requested.
 */
export function unityIncludes(names: readonly string[]): string {
  const requested = new Set(names);
  const seen = new Set<string>();
  const lines: string[] = [];

  for (const library of VENDORED_LIBRARIES) {
    if (!requested.has(library.name)) continue;
    for (const source of library.sources) {
      if (seen.has(source)) continue;
      seen.add(source);
      lines.push(`#include <${source}>`);
    }
  }

  return lines.join('\n');
}
