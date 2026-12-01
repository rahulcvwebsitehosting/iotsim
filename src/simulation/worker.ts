/// <reference lib="webworker" />

import {
  AVRADC,
  AVRIOPort,
  AVRUSART,
  AVRTimer,
  CPU,
  PinState,
  adcConfig,
  avrInstruction,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  usart0Config,
} from 'avr8js';
import { PART_DEFS, type PartDefinition } from '../model/parts';
import { UNO_GPIO, type AvrPortName } from '../board/uno';
import { buildNets, getNet, type Netlist } from '../model/nets';
import type { PropertyValue } from '../model/types';
import type {
  LcdVisual,
  PixelVisual,
  SimCommand,
  SimConfig,
  SimState,
} from './messages';
import { EMPTY_SIM_STATE } from './messages';

type WorkerScope = {
  postMessage: (message: unknown) => void;
  onmessage: ((event: MessageEvent<SimCommand>) => void) | null;
};

const scope = self as unknown as WorkerScope;

const CYCLES_PER_TICK = 256_000; // ~16 ms of simulated time at 16 MHz
const CPU_HZ = 16_000_000;
const FLASH_WORDS = 0x8000;

const portConfigs = { B: portBConfig, C: portCConfig, D: portDConfig };

let cpu: CPU | null = null;
let ports: Record<AvrPortName, AVRIOPort> | null = null;
let usart: AVRUSART | null = null;
let adc: AVRADC | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let config: SimConfig | null = null;
let netlist: Netlist | null = null;
let groundNet: number | undefined;
let powerNets = new Set<number>();
let serialBuffer = '';
let lastStateText = '';
let pressedButtons = new Set<string>();
let pressedKeys = new Set<string>();
let partProperties = new Map<string, Record<string, PropertyValue>>();
let netSignals = new Map<number, NetSignal>();
let lastInputs = new Map<string, boolean>();
let lastLedBrightness = new Map<string, number>();
let servoAngles = new Map<string, number>();
let relayStates = new Map<string, boolean>();
let motorStates = new Map<string, boolean>();
let lcdControllers = new Map<string, LcdController>();
let neopixelPixels = new Map<string, PixelVisual[]>();
let buzzers = new Map<string, { lastEdge: number; lastRise: number; frequency: number }>();
let edgeWatches: EdgeWatch[] = [];
let externalDrivenPins = new Set<string>();
let dhtStates = new Map<string, DhtState>();
let ultrasonicBusy = new Set<string>();
let outputPins = new Map<string, string>();
let outputHigh = new Map<string, number>();
let outputSamples = 0;

interface NetSignal {
  low: boolean;
  high: boolean;
  voltage: number | null;
}

interface EdgeWatch {
  partId: string;
  kind: 'servo' | 'buzzer' | 'neopixel' | 'lcd' | 'dht' | 'sr04';
  boardPin: string;
  last: boolean;
  rise: number;
  lastFall: number;
  bits: number[];
}

interface DhtState {
  hostLowAt: number;
  responding: boolean;
}

function post(event: unknown): void {
  scope.postMessage(event);
}

function loadIntelHex(hex: string, target: Uint8Array): void {
  let baseAddress = 0;
  for (const rawLine of hex.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length < 11 || line[0] !== ':') continue;
    const byteCount = Number.parseInt(line.slice(1, 3), 16);
    const address = Number.parseInt(line.slice(3, 7), 16);
    const recordType = line.slice(7, 9);
    if (recordType === '04') {
      baseAddress = Number.parseInt(line.slice(9, 13), 16) << 16;
      continue;
    }
    if (recordType !== '00') continue;
    for (let i = 0; i < byteCount; i++) {
      const value = Number.parseInt(line.slice(9 + i * 2, 11 + i * 2), 16);
      const offset = baseAddress + address + i;
      if (offset >= 0 && offset < target.length) target[offset] = value;
    }
  }
}

function definitionOf(partId: string): PartDefinition | null {
  if (!config) return null;
  const part = config.parts.find((candidate) => candidate.id === partId);
  if (!part) return null;
  return PART_DEFS[part.type] ?? null;
}

function propertiesOf(partId: string): Record<string, PropertyValue> {
  return partProperties.get(partId) ?? {};
}

function numberProperty(partId: string, key: string, fallback: number): number {
  const value = Number(propertiesOf(partId)[key]);
  return Number.isFinite(value) ? value : fallback;
}

function booleanProperty(partId: string, key: string, fallback: boolean): boolean {
  const value = propertiesOf(partId)[key];
  return typeof value === 'boolean' ? value : fallback;
}

function signalFor(net: number | undefined): NetSignal | undefined {
  if (net === undefined) return undefined;
  return netSignals.get(net);
}

function voltageOf(net: number | undefined): number | null {
  const signal = signalFor(net);
  if (!signal) return null;
  if (signal.low) return 0;
  if (signal.high) return 5;
  return signal.voltage;
}

function boardPinForNet(net: number | undefined): string | undefined {
  if (net === undefined || !netlist || !config) return undefined;
  for (const endpoint of netlist.endpoints.get(net) ?? []) {
    if (endpoint.part === config.boardId && UNO_GPIO[endpoint.pin]) return endpoint.pin;
  }
  return undefined;
}

function readBoardPin(pin: string): boolean {
  if (!ports) return false;
  const mapping = UNO_GPIO[pin];
  if (!mapping) return false;
  const state = ports[mapping.port].pinState(mapping.bit);
  return state === PinState.High || state === PinState.InputPullUp;
}

// The DHT data line is an open-drain bus with a pull-up: an input pin with no
// pull-up still sits high until the sensor pulls it down. Treat Input and
// InputPullUp as released, and only a driven low as a falling edge.
function readWatchPin(kind: EdgeWatch['kind'], pin: string): boolean {
  if (!ports) return false;
  const mapping = UNO_GPIO[pin];
  if (!mapping) return false;
  const state = ports[mapping.port].pinState(mapping.bit);
  if (kind === 'dht') return state !== PinState.Low;
  return state === PinState.High || state === PinState.InputPullUp;
}

function externalPin(pin: string, value: boolean): void {
  if (!ports) return;
  const mapping = UNO_GPIO[pin];
  if (!mapping) return;
  ports[mapping.port].setPin(mapping.bit, value);
}

function driveSensorPin(pin: string | undefined, value: boolean): void {
  if (!pin) return;
  externalDrivenPins.add(pin);
  externalPin(pin, value);
}

function releaseSensorPin(pin: string | undefined): void {
  if (!pin) return;
  externalDrivenPins.delete(pin);
  externalPin(pin, true);
}

function computeNetSignals(): Map<number, NetSignal> {
  const signals = new Map<number, NetSignal>();
  const ensure = (net: number | undefined): NetSignal => {
    if (net === undefined) return { low: false, high: false, voltage: null };
    let signal = signals.get(net);
    if (!signal) {
      signal = { low: false, high: false, voltage: null };
      signals.set(net, signal);
    }
    return signal;
  };

  if (groundNet !== undefined) ensure(groundNet).low = true;
  for (const net of powerNets) ensure(net).high = true;

  if (ports && netlist && config) {
    for (const [pin, mapping] of Object.entries(UNO_GPIO)) {
      const net = getNet(netlist, config.boardId, pin);
      if (net === undefined) continue;
      const state = ports[mapping.port].pinState(mapping.bit);
      if (state === PinState.High) ensure(net).high = true;
      else if (state === PinState.Low) ensure(net).low = true;
    }
  }

  if (config) {
    for (const part of config.parts) {
      const definition = PART_DEFS[part.type];
      if (!definition) continue;
      const sim = definition.sim;
      const props = propertiesOf(part.id);

      if (sim.kind === 'analog-sensor') {
        const level = clamp(Number(props.level ?? 50), 0, 100) / 100;
        const voltage = level * 5;
        const outNet = getNet(netlist!, part.id, sim.outPin);
        ensure(outNet).voltage = voltage;
        if (sim.digitalPin) {
          const active = level * 100 >= Number(props.threshold ?? 50);
          const high = sim.invertDigital ? !active : active;
          const digitalNet = getNet(netlist!, part.id, sim.digitalPin);
          if (high) ensure(digitalNet).high = true;
          else ensure(digitalNet).low = true;
        }
      }

      if (sim.kind === 'digital-sensor') {
        const active = Boolean(props.active);
        const high = sim.activeHigh ? active : !active;
        const outNet = getNet(netlist!, part.id, sim.outPin);
        if (high) ensure(outNet).high = true;
        else ensure(outNet).low = true;
      }

      if (sim.kind === 'heartbeat') {
        const bpm = clamp(Number(props.bpm ?? 72), 30, 200);
        const period = (60 / bpm) * CPU_HZ;
        const phase = (cpu?.cycles ?? 0) % period;
        const high = phase < period * 0.12;
        const outNet = getNet(netlist!, part.id, sim.outPin);
        if (high) ensure(outNet).high = true;
        else ensure(outNet).low = true;
      }

      if (sim.kind === 'pot') {
        const value = clamp(Number(props.value ?? sim.max / 2), 0, sim.max);
        const voltage = (value / sim.max) * 5;
        ensure(getNet(netlist!, part.id, 'SIG')).voltage = voltage;
      }

      if (sim.kind === 'joystick') {
        const x = clamp(Number(props.x ?? 0), -1, 1);
        const y = clamp(Number(props.y ?? 0), -1, 1);
        ensure(getNet(netlist!, part.id, 'HORZ')).voltage = ((x + 1) / 2) * 5;
        ensure(getNet(netlist!, part.id, 'VERT')).voltage = ((y + 1) / 2) * 5;
      }
    }
  }

  return signals;
}

function computeAcquisition(signals: Map<number, NetSignal>): void {
  if (!netlist || !config || !adc) return;
  const channels = [0, 1, 2, 3, 4, 5];
  for (const channel of channels) {
    const net = getNet(netlist, config.boardId, `A${channel}`);
    const signal = signalFor(net);
    let voltage = 0;
    if (signal) {
      if (signal.low) voltage = 0;
      else if (signal.high) voltage = 5;
      else voltage = signal.voltage ?? 0;
    }
    adc.channelValues[channel] = voltage;
  }
  void signals;
}

function applyExternalInputs(signals: Map<number, NetSignal>): void {
  if (!cpu || !ports || !netlist || !config) return;
  for (const [pin, mapping] of Object.entries(UNO_GPIO)) {
    if (externalDrivenPins.has(pin)) continue;
    const net = getNet(netlist, config.boardId, pin);
    if (net === undefined) continue;
    const ddr = cpu.data[portConfigs[mapping.port].DDR];
    if ((ddr & (1 << mapping.bit)) !== 0) continue;

    const signal = signals.get(net);
    let value = true;
    if (net === groundNet) value = false;
    else if (signal?.low && !signal.high) value = false;
    else if (signal?.high) value = true;
    else if (signal?.voltage !== null && signal?.voltage !== undefined) value = signal.voltage >= 2.5;

    if (lastInputs.get(pin) === value) continue;
    lastInputs.set(pin, value);
    ports[mapping.port].setPin(mapping.bit, value);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clearWatches(): void {
  edgeWatches = [];
}

function addWatch(partId: string, kind: EdgeWatch['kind'], boardPin: string | undefined): void {
  if (!boardPin) return;
  edgeWatches.push({
    partId,
    kind,
    boardPin,
    last: readWatchPin(kind, boardPin),
    rise: 0,
    lastFall: 0,
    bits: [],
  });
}

function rebuildWatches(): void {
  clearWatches();
  outputPins = new Map();
  if (!config || !netlist) return;
  for (const part of config.parts) {
    const definition = PART_DEFS[part.type];
    if (!definition) continue;
    const sim = definition.sim;

    if (sim.kind === 'servo') {
      addWatch(part.id, 'servo', boardPinForNet(getNet(netlist, part.id, 'PWM')));
    }

    if (sim.kind === 'led') {
      const pin =
        boardPinForNet(getNet(netlist, part.id, 'A')) ??
        boardPinForNet(getNet(netlist, part.id, 'C'));
      if (pin) outputPins.set(part.id, pin);
    }

    if (sim.kind === 'buzzer') {
      addWatch(
        part.id,
        'buzzer',
        boardPinForNet(getNet(netlist, part.id, '1')) ??
          boardPinForNet(getNet(netlist, part.id, '2')),
      );
    }

    if (sim.kind === 'neopixel') {
      addWatch(part.id, 'neopixel', boardPinForNet(getNet(netlist, part.id, 'DIN')));
      if (!neopixelPixels.has(part.id)) {
        neopixelPixels.set(part.id, Array.from({ length: sim.pixels }, () => ({ r: 0, g: 0, b: 0 })));
      }
    }

    if (sim.kind === 'lcd') {
      const controller = lcdControllers.get(part.id) ?? new LcdController(sim.cols, sim.rows);
      controller.attach(netlist, part.id);
      lcdControllers.set(part.id, controller);
      addWatch(part.id, 'lcd', controller.boardPin('E'));
    }

    if (sim.kind === 'dht22') {
      addWatch(part.id, 'dht', boardPinForNet(getNet(netlist, part.id, 'SDA')));
    }

    if (sim.kind === 'hc-sr04') {
      addWatch(part.id, 'sr04', boardPinForNet(getNet(netlist, part.id, 'TRIG')));
    }
  }
}

function recomputeNets(): void {
  if (!config) return;
  const parts = config.parts.map((part) => ({
    id: part.id,
    type: part.type,
    properties: propertiesOf(part.id),
  }));
  netlist = buildNets({
    boardId: config.boardId,
    parts,
    wires: config.wires,
    pressedButtons,
    pressedKeys,
  });
  groundNet = getNet(netlist, config.boardId, 'GND.1');
  powerNets = new Set(
    ['5V', '3.3V']
      .map((pin) => getNet(netlist as Netlist, config!.boardId, pin))
      .filter((net): net is number => net !== undefined),
  );
  lastInputs = new Map();
  rebuildWatches();
  netSignals = computeNetSignals();
  applyExternalInputs(netSignals);
  computeAcquisition(netSignals);
}

function scanEdges(): void {
  if (!cpu) return;
  for (const watch of edgeWatches) {
    const value = readWatchPin(watch.kind, watch.boardPin);
    if (value === watch.last) continue;
    watch.last = value;
    if (externalDrivenPins.has(watch.boardPin)) continue;
    if (value) onWatchRise(watch);
    else onWatchFall(watch);
  }
}

function onWatchRise(watch: EdgeWatch): void {
  if (!cpu) return;
  watch.rise = cpu.cycles;

  if (watch.kind === 'buzzer') {
    const state = buzzers.get(watch.partId) ?? { lastEdge: 0, lastRise: 0, frequency: 0 };
    if (state.lastRise > 0) {
      const period = cpu.cycles - state.lastRise;
      if (period > 0) state.frequency = CPU_HZ / period;
    }
    state.lastRise = cpu.cycles;
    state.lastEdge = cpu.cycles;
    buzzers.set(watch.partId, state);
  }

  if (watch.kind === 'neopixel') {
    const state = neopixelPixels.get(watch.partId);
    if (state) {
      if (watch.lastFall > 0 && cpu.cycles - watch.lastFall > 800) watch.bits = [];
    }
  }

  if (watch.kind === 'dht') {
    // Rising edge: the host released the line. A long low period is the start pulse.
    const state = dhtStates.get(watch.partId);
    if (state && !state.responding) {
      const lowCycles = cpu.cycles - state.hostLowAt;
      if (state.hostLowAt > 0 && lowCycles >= CPU_HZ * 0.0008) {
        beginDhtResponse(watch);
      }
    }
  }
}

function onWatchFall(watch: EdgeWatch): void {
  if (!cpu) return;

  if (watch.kind === 'servo') {
    const pulse = cpu.cycles - watch.rise;
    if (pulse > 100 && pulse < CPU_HZ / 10) {
      const micros = pulse / 16;
      const angle = clamp(((micros - 500) / 2000) * 180, 0, 180);
      servoAngles.set(watch.partId, angle);
    }
  }

  if (watch.kind === 'buzzer') {
    const state = buzzers.get(watch.partId) ?? { lastEdge: 0, lastRise: 0, frequency: 0 };
    state.lastEdge = cpu.cycles;
    buzzers.set(watch.partId, state);
  }

  if (watch.kind === 'neopixel') {
    const high = cpu.cycles - watch.rise;
    if (watch.lastFall > 0 && cpu.cycles - watch.lastFall > 800) watch.bits = [];
    watch.bits.push(high > 9 ? 1 : 0);
    if (watch.bits.length >= 24) {
      const bits = watch.bits.splice(0, 24);
      const bytes = [0, 0, 0];
      for (let index = 0; index < 24; index++) {
        const byte = Math.floor(index / 8);
        bytes[byte] = (bytes[byte] << 1) | bits[index];
      }
      const pixels = neopixelPixels.get(watch.partId);
      if (pixels) {
        pixels.push({ g: bytes[0] / 255, r: bytes[1] / 255, b: bytes[2] / 255 });
        const definition = definitionOf(watch.partId);
        const maxPixels = definition?.sim.kind === 'neopixel' ? definition.sim.pixels : pixels.length;
        while (pixels.length > maxPixels) pixels.shift();
      }
    }
    watch.lastFall = cpu.cycles;
  }

  if (watch.kind === 'lcd') {
    const controller = lcdControllers.get(watch.partId);
    controller?.onEnableFalling();
  }

  if (watch.kind === 'dht') {
    const state = dhtStates.get(watch.partId) ?? { hostLowAt: 0, responding: false };
    state.hostLowAt = cpu.cycles;
    dhtStates.set(watch.partId, state);
  }

  if (watch.kind === 'sr04') {
    startUltrasonic(watch);
  }
}

function beginDhtResponse(watch: EdgeWatch): void {
  if (!cpu || !netlist || !config) return;
  const part = config.parts.find((candidate) => candidate.id === watch.partId);
  if (!part) return;
  const state = dhtStates.get(watch.partId) ?? { hostLowAt: 0, responding: false };
  state.responding = true;
  state.hostLowAt = 0;
  dhtStates.set(watch.partId, state);

  const temperature = numberProperty(watch.partId, 'temperature', 24);
  const humidity = numberProperty(watch.partId, 'humidity', 55);
  const humidityRaw = clamp(Math.round(humidity * 10), 0, 999);
  const tempRaw = clamp(Math.round(Math.abs(temperature) * 10), 0, 999);
  const tempValue = temperature < 0 ? (0x8000 | tempRaw) : tempRaw;
  const bytes = [
    (humidityRaw >> 8) & 0xff,
    humidityRaw & 0xff,
    (tempValue >> 8) & 0xff,
    tempValue & 0xff,
  ];
  const checksum = (bytes[0] + bytes[1] + bytes[2] + bytes[3]) & 0xff;
  const data = [...bytes, checksum].flatMap((byte) =>
    Array.from({ length: 8 }, (_, bit) => (byte >> (7 - bit)) & 1),
  );

  const sdaNet = getNet(netlist, part.id, 'SDA');
  const sdaPin = boardPinForNet(sdaNet);
  const low = () => driveSensorPin(sdaPin, false);
  const high = () => driveSensorPin(sdaPin, true);

  const schedule = (cycles: number, callback: () => void) => {
    cpu!.addClockEvent(() => callback(), Math.max(1, Math.round(cycles)));
  };

  // Response: the host holds the line high for ~40 us after releasing it.
  // Wait for that phase to end before pulling low, otherwise the host's
  // output driver masks the start pulse. Then 80 us low, 80 us high, and
  // 40 bits of 50 us low plus a 26 us (zero) or 70 us (one) high pulse.
  schedule(CPU_HZ * 0.00003, () => {
    low();
    schedule(CPU_HZ * 0.00008, () => {
      high();
      schedule(CPU_HZ * 0.00008, () => {
        let index = 0;
        const finish = () => {
          // The receiver times the final high pulse by its falling edge.
          low();
          schedule(CPU_HZ * 0.00005, () => {
            releaseSensorPin(sdaPin);
            state.responding = false;
            dhtStates.set(watch.partId, state);
          });
        };
        const nextBit = () => {
          if (index >= data.length) {
            finish();
            return;
          }
          const bit = data[index++];
          low();
          schedule(CPU_HZ * 0.00005, () => {
            high();
            schedule(CPU_HZ * (bit ? 0.00007 : 0.000026), nextBit);
          });
        };
        nextBit();
      });
    });
  });
}

function startUltrasonic(watch: EdgeWatch): void {
  if (!cpu || !netlist || !config) return;
  if (ultrasonicBusy.has(watch.partId)) return;
  const part = config.parts.find((candidate) => candidate.id === watch.partId);
  if (!part) return;
  const echoPin = boardPinForNet(getNet(netlist, part.id, 'ECHO'));
  if (!echoPin) return;
  const distance = clamp(numberProperty(part.id, 'distance', 30), 2, 400);
  const travelCycles = Math.round(((distance * 58) / 1_000_000) * CPU_HZ);
  ultrasonicBusy.add(part.id);
  driveSensorPin(echoPin, false);

  cpu.addClockEvent(() => {
    driveSensorPin(echoPin, true);
    cpu!.addClockEvent(() => {
      // Idle low: the echo line is push-pull, and pulseIn needs a falling edge.
      driveSensorPin(echoPin, false);
      ultrasonicBusy.delete(part.id);
    }, Math.max(1, travelCycles));
  }, Math.round(CPU_HZ * 0.00002));
}

class LcdController {
  readonly cols: number;
  readonly rows: number;
  private fourBit = true;
  private highNibble = 0;
  private haveHigh = false;
  private address = 0;
  private entryIncrement = true;
  private displayOn = true;
  private cursorOn = false;
  private blinkOn = false;
  private readonly ddram = new Uint8Array(128).fill(0x20);
  private pins = new Map<string, string | undefined>();

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
  }

  attach(netlist: Netlist, partId: string): void {
    this.pins.clear();
    for (const pin of ['RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7']) {
      const net = getNet(netlist, partId, pin);
      this.pins.set(pin, boardPinForNet(net));
    }
    this.fourBit = !['D0', 'D1', 'D2', 'D3'].every((pin) => Boolean(this.pins.get(pin)));
  }

  boardPin(pin: string): string | undefined {
    return this.pins.get(pin);
  }

  private read(pin: string): boolean {
    const boardPin = this.pins.get(pin);
    return boardPin ? readBoardPin(boardPin) : false;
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
      this.address = byte & 0x7f;
    } else if (byte & 0x40) {
      // CGRAM address; custom glyphs are ignored.
    } else if (byte & 0x20) {
      this.fourBit = (byte & 0x10) === 0;
    } else if (byte & 0x10) {
      const shiftRight = (byte & 0x08) !== 0;
      if (byte & 0x04) {
        this.address = (this.address + (shiftRight ? -1 : 1)) & 0x7f;
      }
    } else if (byte & 0x08) {
      this.displayOn = (byte & 0x04) !== 0;
      this.cursorOn = (byte & 0x02) !== 0;
      this.blinkOn = (byte & 0x01) !== 0;
    } else if (byte & 0x04) {
      this.entryIncrement = (byte & 0x02) !== 0;
    } else if (byte & 0x02) {
      this.address = 0;
    } else if (byte & 0x01) {
      this.ddram.fill(0x20);
      this.address = 0;
      this.entryIncrement = true;
    }
  }

  private writeData(byte: number): void {
    if (this.address < this.ddram.length) this.ddram[this.address] = byte;
    this.address = (this.address + (this.entryIncrement ? 1 : -1)) & 0x7f;
  }

  private get offsets(): number[] {
    if (this.rows === 4) return [0x00, 0x40, 0x14, 0x54];
    if (this.rows === 2) return [0x00, 0x40];
    return [0x00];
  }

  private rowCol(): { row: number; column: number } {
    for (let row = 0; row < this.offsets.length; row++) {
      const offset = this.offsets[row];
      if (this.address >= offset && this.address < offset + this.cols) {
        return { row, column: this.address - offset };
      }
    }
    return { row: 0, column: 0 };
  }

  text(): string {
    if (!this.displayOn) return '';
    return this.offsets
      .slice(0, this.rows)
      .map((offset) =>
        Array.from(this.ddram.slice(offset, offset + this.cols))
          .map((char) => String.fromCharCode(char))
          .join(''),
      )
      .join('\n');
  }

  visual(backlight: boolean): LcdVisual {
    const { row, column } = this.rowCol();
    return {
      text: this.text(),
      cursorX: column,
      cursorY: row,
      backlight,
    };
  }

  cursorVisible(): boolean {
    return this.cursorOn;
  }

  blinkVisible(): boolean {
    return this.blinkOn;
  }
}

function computeState(): SimState {
  const state: SimState = {
    ...EMPTY_SIM_STATE,
    leds: {},
    rgb: {},
    bars: {},
    sevenSeg: {},
    buzzers: {},
    servos: {},
    relays: {},
    motors: {},
    lcds: {},
    neopixels: {},
    sensors: {},
    adc: [],
  };
  if (!config || !netlist) return state;
  const nets = netlist;

  for (const part of config.parts) {
    const definition = PART_DEFS[part.type];
    if (!definition) continue;
    const sim = definition.sim;

    if (sim.kind === 'led') {
      const anode = voltageOf(getNet(netlist, part.id, 'A'));
      const cathode = voltageOf(getNet(netlist, part.id, 'C'));
      const conducting = anode !== null && cathode !== null && anode > 1.8 && cathode < 1.2;
      const duty = outputPins.has(part.id) ? dutyOf(part.id) : conducting ? 1 : 0;
      const target = conducting ? duty : 0;
      const previous = lastLedBrightness.get(part.id) ?? 0;
      const brightness = previous * 0.35 + target * 0.65;
      const visual = Math.abs(brightness - previous) < 0.004 ? previous : brightness;
      lastLedBrightness.set(part.id, visual);
      state.leds[part.id] = {
        on: visual > 0.03,
        brightness: visual < 0.02 ? 0 : Math.min(1, visual),
      };
    }

    if (sim.kind === 'rgb-led') {
      const common = voltageOf(getNet(netlist, part.id, 'COM'));
      const channel = (pin: string): number => {
        const voltage = voltageOf(getNet(nets, part.id, pin));
        return common !== null && common < 1.2 && voltage !== null && voltage > 1.8 ? 1 : 0;
      };
      state.rgb[part.id] = { r: channel('R'), g: channel('G'), b: channel('B') };
    }

    if (sim.kind === 'bar') {
      const values: number[] = [];
      for (let channel = 1; channel <= sim.channels; channel++) {
        const anode = voltageOf(getNet(netlist, part.id, `A${channel}`));
        const cathode = voltageOf(getNet(netlist, part.id, `C${channel}`));
        values.push(anode !== null && cathode !== null && anode > 1.8 && cathode < 1.2 ? 1 : 0);
      }
      state.bars[part.id] = values;
    }

    if (sim.kind === 'sevenseg') {
      const commonA = voltageOf(getNet(netlist, part.id, 'COM.1'));
      const commonB = voltageOf(getNet(netlist, part.id, 'COM.2'));
      const commonLow = (commonA !== null && commonA < 1.2) || (commonB !== null && commonB < 1.2);
      const commonHigh = (commonA !== null && commonA > 1.8) || (commonB !== null && commonB > 1.8);
      const activeHigh = commonLow || !commonHigh;
      const segments = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'].map((pin) => {
        const voltage = voltageOf(getNet(nets, part.id, pin));
        const high = voltage !== null && voltage > 1.8;
        return activeHigh ? (high ? 1 : 0) : high ? 0 : 1;
      });
      state.sevenSeg[part.id] = segments;
    }

    if (sim.kind === 'buzzer') {
      const buzzer = buzzers.get(part.id);
      const active = Boolean(buzzer && cpu && cpu.cycles - buzzer.lastEdge < CPU_HZ * 0.25 && buzzer.frequency > 20);
      state.buzzers[part.id] = {
        active,
        frequency: buzzer ? Math.round(buzzer.frequency) : 0,
      };
    }

    if (sim.kind === 'servo') {
      state.servos[part.id] = { angle: servoAngles.get(part.id) ?? 90 };
    }

    if (sim.kind === 'relay') {
      const coil1 = voltageOf(getNet(netlist, part.id, 'COIL1'));
      const coil2 = voltageOf(getNet(netlist, part.id, 'COIL2'));
      const energized =
        (coil1 !== null && coil1 > 2) && (coil2 === null || coil2 < 1.2);
      relayStates.set(part.id, energized);
      state.relays[part.id] = energized;
    }

    if (sim.kind === 'motor') {
      const a = voltageOf(getNet(netlist, part.id, '1'));
      const b = voltageOf(getNet(netlist, part.id, '2'));
      const on = a !== null && b !== null && Math.abs(a - b) > 2;
      motorStates.set(part.id, on);
      state.motors[part.id] = on;
    }

    if (sim.kind === 'traffic') {
      const values = ['R', 'Y', 'G'].map((pin) => {
        const voltage = voltageOf(getNet(nets, part.id, pin));
        return voltage !== null && voltage > 1.8 ? 1 : 0;
      });
      state.bars[part.id] = values;
    }

    if (sim.kind === 'lcd') {
      const controller = lcdControllers.get(part.id);
      if (controller) {
        state.lcds[part.id] = controller.visual(booleanProperty(part.id, 'backlight', true));
      }
    }

    if (sim.kind === 'neopixel') {
      state.neopixels[part.id] = (neopixelPixels.get(part.id) ?? []).map((pixel) => ({ ...pixel }));
    }

    if (
      sim.kind === 'analog-sensor' ||
      sim.kind === 'digital-sensor' ||
      sim.kind === 'heartbeat' ||
      sim.kind === 'hc-sr04' ||
      sim.kind === 'dht22' ||
      sim.kind === 'joystick'
    ) {
      const props = propertiesOf(part.id);
      let active = false;
      let value = 0;
      if (sim.kind === 'analog-sensor') {
        value = Number(props.level ?? 50);
        active = value >= Number(props.threshold ?? 50);
      } else if (sim.kind === 'digital-sensor') {
        active = Boolean(props.active);
        value = active ? 100 : 0;
      } else if (sim.kind === 'heartbeat') {
        const bpm = Number(props.bpm ?? 72);
        const period = (60 / clamp(bpm, 30, 200)) * CPU_HZ;
        active = Boolean(cpu && cpu.cycles % period < period * 0.12);
        value = bpm;
      } else if (sim.kind === 'hc-sr04') {
        active = ultrasonicBusy.has(part.id);
        value = Number(props.distance ?? 30);
      } else if (sim.kind === 'dht22') {
        active = dhtStates.get(part.id)?.responding ?? false;
        value = Number(props.temperature ?? 24);
      } else if (sim.kind === 'joystick') {
        active = Boolean(props.pressed);
        value = Number(props.x ?? 0) * 100;
      }
      state.sensors[part.id] = { active, value };
    }
  }

  state.d13 = Boolean(ports && ports.B.pinState(5) === PinState.High);
  state.adc = adc ? adc.channelValues.slice(0, 6).map((value: number) => Number((value ?? 0).toFixed(2))) : [];
  return state;
}

function publishState(force = false): void {
  const state = computeState();
  const serialized = JSON.stringify(state);
  if (!force && serialized === lastStateText) return;
  lastStateText = serialized;
  post({ type: 'state', state });
}

function flushSerial(): void {
  if (!serialBuffer) return;
  post({ type: 'serial', text: serialBuffer });
  serialBuffer = '';
}

function sampleOutputs(): void {
  for (const [partId, pin] of outputPins) {
    if (readBoardPin(pin)) {
      outputHigh.set(partId, (outputHigh.get(partId) ?? 0) + 1);
    }
  }
  outputSamples += 1;
}

function dutyOf(partId: string): number {
  if (outputSamples === 0) return 0;
  return (outputHigh.get(partId) ?? 0) / outputSamples;
}

function step(): void {
  if (!cpu) return;
  try {
    outputHigh = new Map();
    outputSamples = 0;
    for (let i = 0; i < CYCLES_PER_TICK; i++) {
      avrInstruction(cpu);
      cpu.tick();
      if (i > 0 && i % 16_000 === 0) sampleOutputs();
    }
    sampleOutputs();
    netSignals = computeNetSignals();
    applyExternalInputs(netSignals);
    computeAcquisition(netSignals);
    publishState();
    flushSerial();
  } catch (error) {
    stopClock();
    post({
      type: 'error',
      message: error instanceof Error ? error.message : 'Simulation stopped unexpectedly',
    });
  }
}

function stopClock(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

function initialize(hex: string, nextConfig: SimConfig): void {
  stopClock();
  config = nextConfig;
  pressedButtons = new Set();
  pressedKeys = new Set();
  serialBuffer = '';
  lastStateText = '';
  partProperties = new Map(
    nextConfig.parts.map((part) => [part.id, { ...part.properties }]),
  );
  lastInputs = new Map();
  lastLedBrightness = new Map();
  servoAngles = new Map();
  relayStates = new Map();
  motorStates = new Map();
  lcdControllers = new Map();
  neopixelPixels = new Map();
  buzzers = new Map();
  dhtStates = new Map();
  ultrasonicBusy = new Set();
  externalDrivenPins = new Set();

  const program = new Uint16Array(FLASH_WORDS);
  loadIntelHex(hex, new Uint8Array(program.buffer));

  cpu = new CPU(program);
  const timers = [
    new AVRTimer(cpu, timer0Config),
    new AVRTimer(cpu, timer1Config),
    new AVRTimer(cpu, timer2Config),
  ];
  void timers;

  ports = {
    B: new AVRIOPort(cpu, portBConfig),
    C: new AVRIOPort(cpu, portCConfig),
    D: new AVRIOPort(cpu, portDConfig),
  };

  adc = new AVRADC(cpu, adcConfig);
  usart = new AVRUSART(cpu, usart0Config, 16e6);
  usart.onByteTransmit = (byte: number) => {
    serialBuffer += String.fromCharCode(byte);
    if (serialBuffer.length > 4096) flushSerial();
  };

  for (const port of Object.values(ports)) {
    port.addListener(() => {
      scanEdges();
      // A scanned keypad changes the matrix within a single host loop pass, so
      // propagate row drives to the column inputs before the next read.
      if (pressedKeys.size > 0) {
        netSignals = computeNetSignals();
        applyExternalInputs(netSignals);
      }
    });
  }

  recomputeNets();
  publishState(true);
  timer = setInterval(step, 16);
}

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type === 'init') {
    initialize(message.hex, message.config);
    return;
  }
  if (message.type === 'button') {
    if (message.pressed) pressedButtons.add(message.partId);
    else pressedButtons.delete(message.partId);
    recomputeNets();
    publishState(true);
    return;
  }
  if (message.type === 'keypad') {
    const key = `${message.partId}:R${message.row + 1}:C${message.column + 1}`;
    if (message.pressed) pressedKeys.add(key);
    else pressedKeys.delete(key);
    recomputeNets();
    publishState(true);
    return;
  }
  if (message.type === 'part') {
    const current = partProperties.get(message.partId) ?? {};
    partProperties.set(message.partId, { ...current, ...message.properties });
    recomputeNets();
    publishState(true);
  }
};
