import { describe, expect, it } from 'vitest';
import { LcdController } from './lcd';
import { buildNets } from '../model/nets';
import type { PartType } from '../model/types';

const boardId = 'uno1';

interface Harness {
  lcd: LcdController;
  /** Writes one byte over the 4-bit bus and latches it on the falling edge. */
  write: (value: number, rs: boolean) => void;
}

/**
 * Builds an LCD controller wired to the Uno and returns a helper that drives
 * the bus the way a sketch would.
 */
function harness(cols = 16, rows = 2): Harness {
  const nets = buildNets({
    boardId,
    parts: [{ id: 'lcd1', type: 'wokwi-lcd1602' as PartType }],
    wires: [
      { from: { part: boardId, pin: '12' }, to: { part: 'lcd1', pin: 'RS' } },
      { from: { part: boardId, pin: '11' }, to: { part: 'lcd1', pin: 'E' } },
      { from: { part: boardId, pin: '5' }, to: { part: 'lcd1', pin: 'D4' } },
      { from: { part: boardId, pin: '4' }, to: { part: 'lcd1', pin: 'D5' } },
      { from: { part: boardId, pin: '3' }, to: { part: 'lcd1', pin: 'D6' } },
      { from: { part: boardId, pin: '2' }, to: { part: 'lcd1', pin: 'D7' } },
    ],
  });

  const levels = new Map<string, boolean>();
  const lcd = new LcdController(cols, rows);
  lcd.attach(nets, 'lcd1', boardId, (pin) => levels.get(pin) ?? false);

  const set = (pin: string, high: boolean) => {
    levels.set(pin, high);
  };

  /** Sends one nibble and pulses the enable line. */
  const sendNibble = (nibble: number, rs: boolean) => {
    set('12', rs);
    for (let bit = 0; bit < 4; bit++) {
      // LCD D4..D7 are wired to board pins 5, 4, 3 and 2.
      set(String(5 - bit), Boolean((nibble >> bit) & 0x1));
    }
    set('11', true);
    set('11', false);
    lcd.onEnableFalling();
  };

  return {
    lcd,
    write: (value: number, rs: boolean) => {
      sendNibble((value >> 4) & 0x0f, rs);
      sendNibble(value & 0x0f, rs);
    },
  };
}

describe('LcdController', () => {
  it('writes text to the first row', () => {
    const h = harness();
    h.write(0x28, false); // function set, 4-bit, 2 lines
    h.write(0x0c, false); // display on
    for (const char of 'Hello') h.write(char.charCodeAt(0), true);
    expect(h.lcd.text().split('\n')[0]).toBe('Hello           ');
  });

  it('writes text to the second row instead of into CGRAM', () => {
    const h = harness();
    h.write(0x28, false);
    h.write(0x0c, false);
    h.write(0x80 | 0x40, false); // set DDRAM address to the second row
    for (const char of 'World') h.write(char.charCodeAt(0), true);

    const rows = h.lcd.text().split('\n');
    expect(rows[0]).toBe('                ');
    expect(rows[1]).toBe('World           ');
    // The custom glyph memory must stay empty.
    expect(h.lcd.glyphs().every((glyph) => glyph.every((row) => row === 0))).toBe(true);
  });

  it('stores a custom glyph in CGRAM and keeps it out of the display', () => {
    const h = harness();
    h.write(0x28, false);
    h.write(0x0c, false);
    h.write(0x40, false); // set CGRAM address to glyph 0
    for (const row of [0x1f, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1f, 0x00]) {
      h.write(row, true);
    }
    const glyphs = h.lcd.glyphs();
    expect(glyphs).toHaveLength(8);
    expect(glyphs[0][0]).toBe(0x1f);
    expect(glyphs[0][7]).toBe(0x00);
    // The display itself is untouched.
    expect(h.lcd.text().split('\n')[0]).toBe('                ');
  });

  it('goes back to DDRAM after a CGRAM definition', () => {
    const h = harness();
    h.write(0x28, false);
    h.write(0x0c, false);
    h.write(0x40, false); // CGRAM address 0
    h.write(0x1f, true);
    h.write(0x80, false); // back to DDRAM address 0
    for (const char of 'OK') h.write(char.charCodeAt(0), true);
    expect(h.lcd.text().split('\n')[0]).toBe('OK              ');
  });

  it('reports the cursor position and visibility', () => {
    const h = harness();
    h.write(0x28, false);
    h.write(0x0f, false); // display on, cursor on, blink on
    for (const char of 'AB') h.write(char.charCodeAt(0), true);
    const visual = h.lcd.visual(true);
    expect(visual.cursorX).toBe(2);
    expect(visual.cursorY).toBe(0);
    expect(visual.cursorVisible).toBe(true);
    expect(visual.blinkVisible).toBe(true);
  });

  it('exposes the character codes for the element renderer', () => {
    const h = harness();
    h.write(0x28, false);
    h.write(0x0c, false);
    for (const char of 'Hi') h.write(char.charCodeAt(0), true);
    const characters = h.lcd.characters();
    expect(characters).toHaveLength(32);
    expect(characters[0]).toBe('H'.charCodeAt(0));
    expect(characters[1]).toBe('i'.charCodeAt(0));
    expect(characters[16]).toBe(0x20);
  });

  it('honours the display-off command', () => {
    const h = harness();
    h.write(0x28, false);
    h.write(0x0c, false);
    for (const char of 'Hi') h.write(char.charCodeAt(0), true);
    h.write(0x08, false); // display off
    expect(h.lcd.text()).toBe('');
  });
});
