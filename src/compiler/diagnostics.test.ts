import { describe, expect, it } from 'vitest';
import { cleanCompilerMessage, parseCompilerError } from './diagnostics';

describe('parseCompilerError', () => {
  it('extracts the source error and ignores downstream linker noise', () => {
    const raw = [
      'avr-ld did not produce /build/HorangFirmware.elf',
      "[cc1plus] sketch.ino:5:20: error: 'HIG' was not declared in this scope",
      '[avr-ld] undefined reference to `setup',
      '[avr-ld] undefined reference to `loop',
    ].join('\n');

    const diagnostics = parseCompilerError(raw);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      file: 'sketch.ino',
      line: 5,
      column: 20,
      severity: 'error',
      message: "'HIG' was not declared in this scope",
    });
  });

  it('maps a missing header to the include line', () => {
    const diagnostics = parseCompilerError(
      '[cc1plus] /work/sketch.ino:1:10: fatal error: LiquidCrystal.h: No such file or directory',
    );
    expect(diagnostics[0]).toMatchObject({
      file: 'sketch.ino',
      line: 1,
      column: 10,
      severity: 'error',
    });
    expect(diagnostics[0].message).toContain('LiquidCrystal.h');
  });

  it('deduplicates repeated diagnostics', () => {
    const line = '[cc1plus] sketch.ino:2:3: warning: unused variable';
    expect(parseCompilerError(`${line}\n${line}`)).toHaveLength(1);
  });
});

describe('cleanCompilerMessage', () => {
  it('removes tool prefixes and misleading setup/loop errors', () => {
    const clean = cleanCompilerMessage(
      [
        '[cc1plus] sketch.ino:5:20: error: bad',
        '[avr-ld] undefined reference to `setup',
        '[avr-ld] undefined reference to `loop',
      ].join('\n'),
    );
    expect(clean).toBe('sketch.ino:5:20: error: bad');
  });
});
