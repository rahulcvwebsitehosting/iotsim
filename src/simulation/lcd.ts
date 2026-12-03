import type { Netlist } from '../model/nets';
import { getNet } from '../model/nets';
import type { LcdVisual } from './messages';

export interface LcdPinMap {
  /** Board pin behind each LCD pin, e.g. `E` -> `11`. */
  pins: Map<string, string | undefined>;
  /** Reads the level presented on a board pin. */
  readPin: (boardPin: string) => boolean;
}

/**
 * A model of the HD44780 character LCD controller.
 *
 * The controller is driven over the raw bus: the sketch writes RS/RW/E and the
 * data lines, and every falling edge on E latches a nibble or a byte.
 */
export class LcdController {
  readonly cols: number;
  readonly rows: number;
  private fourBit = true;
  private highNibble = 0;
  private haveHigh = false;
  private address = 0;
  /**
   * The HD44780 has two address spaces. "Set DDRAM address" (bit 7 set) and
   * "Set CGRAM address" (bit 6 set, bit 7 clear) switch between them, so the
   * mode has to be remembered: on a two-row display the second row lives at
   * DDRAM 0x40, which is exactly where CGRAM starts.
   */
  private addressMode: 'ddram' | 'cgram' = 'ddram';
  private entryIncrement = true;
  private displayOn = true;
  private cursorOn = false;
  private blinkOn = false;
  private displayOffset = 0;
  private readonly ddram = new Uint8Array(128).fill(0x20);
  private readonly cgram = new Uint8Array(64);
  private cgramUsed = false;
  private pins = new Map<string, string | undefined>();
  private readPin: (boardPin: string) => boolean = () => false;

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
  }

  attach(
    netlist: Netlist,
    partId: string,
    boardId: string,
    readPin?: (boardPin: string) => boolean,
  ): void {
    this.pins.clear();
    if (readPin) this.readPin = readPin;
    for (const pin of ['RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7']) {
      const net = getNet(netlist, partId, pin);
      this.pins.set(pin, LcdController.boardPinForNet(netlist, boardId, net));
    }
    this.fourBit = !['D0', 'D1', 'D2', 'D3'].every((pin) => Boolean(this.pins.get(pin)));
  }

  /**
   * Finds the board pin on the same net as the given LCD pin.
   *
   * The netlist knows every endpoint, so the board pin can be looked up
   * without reaching back into the worker.
   */
  private static boardPinForNet(
    netlist: Netlist,
    boardId: string,
    net: number | undefined,
  ): string | undefined {
    if (net === undefined) return undefined;
    for (const endpoint of netlist.endpoints.get(net) ?? []) {
      if (endpoint.part !== boardId) continue;
      if (/^(?:[0-9]|1[0-3]|A[0-5])$/.test(endpoint.pin)) return endpoint.pin;
    }
    return undefined;
  }

  boardPin(pin: string): string | undefined {
    return this.pins.get(pin);
  }

  private read(pin: string): boolean {
    const boardPin = this.pins.get(pin);
    return boardPin ? this.readPin(boardPin) : false;
  }

  private readNibble(): number {
    let value = 0;
    for (let bit = 0; bit < 4; bit++) {
      if (this.read(`D${bit + 4}`)) value |= 1 << bit;
    }
    return value;
  }

  private readByte(): number {
    let value = 0;
    for (let bit = 0; bit < 8; bit++) {
      if (this.read(`D${bit}`)) value |= 1 << bit;
    }
    return value;
  }

  onEnableFalling(): void {
    if (this.read('RW')) return;
    const rs = this.read('RS');
    if (this.fourBit) {
      const nibble = this.readNibble();
      if (!this.haveHigh) {
        this.highNibble = nibble;
        this.haveHigh = true;
        return;
      }
      this.haveHigh = false;
      this.process((this.highNibble << 4) | nibble, rs);
    } else {
      this.process(this.readByte(), rs);
    }
  }

  private process(byte: number, rs: boolean): void {
    if (rs) {
      this.writeData(byte);
      return;
    }
    if (byte & 0x80) {
      // Set DDRAM address.
      this.address = byte & 0x7f;
      this.addressMode = 'ddram';
      return;
    }
    if (byte & 0x40) {
      // Set CGRAM address: the next eight bytes define a custom glyph.
      this.address = byte & 0x3f;
      this.addressMode = 'cgram';
      this.cgramUsed = true;
      return;
    }
    if (byte & 0x20) {
      // Function set: 0x10 selects the 8-bit bus.
      this.fourBit = (byte & 0x10) === 0;
      return;
    }
    if (byte & 0x10) {
      // Cursor or display shift.
      //   bit 3 clear -> move the cursor, bit 3 set -> shift the display
      //   bit 2 clear -> left,             bit 2 set  -> right
      const shiftDisplay = (byte & 0x08) !== 0;
      const right = (byte & 0x04) !== 0;
      if (shiftDisplay) {
        this.displayOffset = Math.max(0, Math.min(0x7f, this.displayOffset + (right ? -1 : 1)));
      } else {
        this.address = (this.address + (right ? 1 : -1)) & 0x7f;
      }
      return;
    }
    if (byte & 0x08) {
      // Display control: display / cursor / blink.
      this.displayOn = (byte & 0x04) !== 0;
      this.cursorOn = (byte & 0x02) !== 0;
      this.blinkOn = (byte & 0x01) !== 0;
      return;
    }
    if (byte & 0x04) {
      // Entry mode set.
      this.entryIncrement = (byte & 0x02) !== 0;
      return;
    }
    if (byte & 0x02) {
      // Return home.
      this.address = 0;
      this.addressMode = 'ddram';
      this.displayOffset = 0;
      return;
    }
    if (byte & 0x01) {
      // Clear display.
      this.ddram.fill(0x20);
      this.address = 0;
      this.addressMode = 'ddram';
      this.displayOffset = 0;
      this.entryIncrement = true;
    }
  }

  private writeData(byte: number): void {
    if (this.addressMode === 'cgram') {
      // Custom glyph definition.
      const index = this.address & 0x3f;
      if (index < this.cgram.length) this.cgram[index] = byte;
      this.address = (this.address + 1) & 0x3f;
      return;
    }
    if (this.address < this.ddram.length) this.ddram[this.address] = byte;
    this.address = (this.address + (this.entryIncrement ? 1 : -1)) & 0x7f;
  }

  private get offsets(): number[] {
    if (this.rows === 4) return [0x00, 0x40, 0x14, 0x54];
    if (this.rows === 2) return [0x00, 0x40];
    return [0x00];
  }

  private rowCol(): { row: number; column: number } {
    if (this.addressMode === 'cgram') return { row: 0, column: 0 };
    for (let row = 0; row < this.offsets.length; row++) {
      const offset = this.offsets[row];
      if (this.address >= offset && this.address < offset + this.cols) {
        return { row, column: this.address - offset };
      }
    }
    return { row: 0, column: 0 };
  }

  /** Raw character codes of the visible window, row by row. */
  characters(): number[] {
    const result: number[] = [];
    for (const offset of this.offsets.slice(0, this.rows)) {
      for (let column = 0; column < this.cols; column++) {
        const index = offset + this.displayOffset + column;
        result.push(index < this.ddram.length ? this.ddram[index] : 0x20);
      }
    }
    return result;
  }

  text(): string {
    if (!this.displayOn) return '';
    return this.offsets
      .slice(0, this.rows)
      .map((offset) =>
        Array.from(this.ddram.slice(offset + this.displayOffset, offset + this.displayOffset + this.cols))
          .map((char) => (char < 0x20 ? ' ' : String.fromCharCode(char)))
          .join(''),
      )
      .join('\n');
  }

  /** Custom glyphs (CGRAM 0-7), eight rows of five pixels each. */
  glyphs(): number[][] {
    if (!this.cgramUsed) return [];
    const result: number[][] = [];
    for (let glyph = 0; glyph < 8; glyph++) {
      const rows: number[] = [];
      for (let row = 0; row < 8; row++) rows.push(this.cgram[glyph * 8 + row] & 0x1f);
      result.push(rows);
    }
    return result;
  }

  visual(backlight: boolean): LcdVisual {
    const { row, column } = this.rowCol();
    return {
      text: this.text(),
      cursorX: column,
      cursorY: row,
      backlight,
      cursorVisible: this.cursorOn,
      blinkVisible: this.blinkOn,
      characters: this.characters(),
      glyphs: this.glyphs(),
    };
  }
}
