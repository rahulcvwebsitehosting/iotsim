import { describe, expect, it } from 'vitest';
import {
  detectLibraries,
  scanIncludedHeaders,
  unityIncludes,
  VENDORED_LIBRARIES,
} from './libraries';

describe('scanIncludedHeaders', () => {
  it('finds angle and quote includes', () => {
    expect(scanIncludedHeaders('#include <LiquidCrystal.h>\n')).toEqual([
      'LiquidCrystal.h',
    ]);
    expect(scanIncludedHeaders('#include "Keypad.h"\n')).toEqual(['Keypad.h']);
  });

  it('finds an include that is not at the start of the line', () => {
    expect(scanIncludedHeaders('  #  include <Servo.h>\n')).toEqual(['Servo.h']);
  });

  it('ignores an include that is commented out', () => {
    expect(scanIncludedHeaders('// #include <LiquidCrystal.h>\n')).toEqual([]);
    expect(scanIncludedHeaders('/* #include <LiquidCrystal.h> */\n')).toEqual([]);
  });

  it('ignores an include inside a string literal', () => {
    expect(scanIncludedHeaders('const char *s = "#include <Nope.h>";\n')).toEqual([]);
  });

  it('handles a line continuation', () => {
    expect(scanIncludedHeaders('#include \\\n  <LiquidCrystal.h>\n')).toEqual([
      'LiquidCrystal.h',
    ]);
  });

  it('returns an empty list for a sketch without includes', () => {
    expect(scanIncludedHeaders('void setup() {}\nvoid loop() {}\n')).toEqual([]);
  });
});

describe('detectLibraries', () => {
  it('finds a vendored library by its header', () => {
    expect(detectLibraries('#include <LiquidCrystal.h>\n')).toEqual(['LiquidCrystal']);
    expect(detectLibraries('#include <Adafruit_NeoPixel.h>\n')).toEqual([
      'Adafruit_NeoPixel',
    ]);
    expect(detectLibraries('#include <Keypad.h>\n')).toEqual(['Keypad']);
  });

  it('ignores libraries that ship as prebuilt object files', () => {
    expect(detectLibraries('#include <Servo.h>\n')).toEqual([]);
    expect(detectLibraries('#include <DHT.h>\n')).toEqual([]);
    expect(detectLibraries('#include <Wire.h>\n')).toEqual([]);
  });

  it('ignores an unknown header', () => {
    expect(detectLibraries('#include <SomethingElse.h>\n')).toEqual([]);
  });

  it('returns each library once', () => {
    expect(
      detectLibraries('#include <LiquidCrystal.h>\n#include <LiquidCrystal.h>\n'),
    ).toEqual(['LiquidCrystal']);
  });

  it('returns several libraries in catalog order', () => {
    const names = detectLibraries(
      '#include <Stepper.h>\n#include <LiquidCrystal.h>\n#include <Keypad.h>\n',
    );
    const catalogOrder = VENDORED_LIBRARIES.map((library) => library.name);
    expect(names).toHaveLength(3);
    expect(names).toEqual(
      catalogOrder.filter((name) => names.includes(name)),
    );
  });

  it('ignores a commented out include', () => {
    expect(detectLibraries('// #include <LiquidCrystal.h>\n')).toEqual([]);
  });
});

describe('unityIncludes', () => {
  it('is empty when nothing was requested', () => {
    expect(unityIncludes([])).toBe('');
  });

  it('includes the source of the requested library', () => {
    expect(unityIncludes(['LiquidCrystal'])).toBe('#include <LiquidCrystal.cpp>');
  });

  it('includes every source of a multi-file library', () => {
    const unity = unityIncludes(['Keypad']);
    expect(unity).toContain('#include <Key.cpp>');
    expect(unity).toContain('#include <Keypad.cpp>');
  });

  it('ignores an unknown library', () => {
    expect(unityIncludes(['NotALibrary'])).toBe('');
  });

  it('never emits the same source twice', () => {
    const unity = unityIncludes(['LiquidCrystal', 'LiquidCrystal']);
    expect(unity).toBe('#include <LiquidCrystal.cpp>');
  });
});
