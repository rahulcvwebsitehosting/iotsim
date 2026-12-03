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
  PixelVisual,
  SimCommand,
  SimConfig,
  SimState,
} from './messages';
import { EMPTY_SIM_STATE } from './messages';
import { LcdController } from './lcd';
import { DutyCounter } from './pwm';

type WorkerScope = {
  postMessage: (message: unknown) => void;
  onmessage: ((event: MessageEvent<SimCommand>) => void) | null;
};

const scope = self as unknown as WorkerScope;

/** One animation frame of simulated time: 16 ms at 16 MHz. */
const CYCLES_PER_TICK = 256_000;
/** PWM outputs are sampled every 2 000 cycles (~8 kHz) for a stable duty. */
const SAMPLE_INTERVAL_CYCLES = 2_000;
/** Safety net: an instruction always costs at least one cycle. */
const MAX_INSTRUCTIONS_PER_TICK = CYCLES_PER_TICK * 4;
const CPU_HZ = 16_000_000;
const FLASH_WORDS = 0x8000;
/** NeoPixel reset / latch time in cycles (50 us at 16 MHz). */
const NEOPIXEL_RESET_CYCLES = 800;
/** HD44780 timing constants. */
const LCD_SERVO_MIN_US = 544;
const LCD_SERVO_MAX_US = 2400;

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
let serialBytes: number[] = [];
let lastStateText = '';
let pressedButtons = new Set<string>();
let pressedKeys = new Set<string>();
let joystickButtons = new Set<string>();
let partProperties = new Map<string, Record<string, PropertyValue>>();
/** Signals produced by rails and sensors, without any MCU pin contribution. */
let staticSignals = new Map<number, NetSignal>();
/** Full picture: static signals + MCU pin states + resistor pulls. */
let netSignals = new Map<number, NetSignal>();
/** net id -> Uno GPIO pins sitting on that net. */
let boardPinsByNet = new Map<number, string[]>();
/** `port+bit` -> Uno pin name. */
let boardPinByPortBit = new Map<string, string>();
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
/** LED drive pins, so PWM brightness can be derived from the sampled duty. */
let ledDrives = new Map<string, LedDrive>();
/** Every pin whose high/low level is sampled for duty-cycle measurement. */
let sampledPins = new Set<string>();
/** Duty-cycle meter for the sampled pins. */
const dutyCounter = new DutyCounter();
let lastSampleCycle = 0;

interface NetSignal {
  low: boolean;
  high: boolean;
  voltage: number | null;
}

interface LedDrive {
  anodePin?: string;
  cathodePin?: string;
}

interface EdgeWatch {
  partId: string;
  kind: 'servo' | 'buzzer' | 'neopixel' | 'lcd' | 'dht' | 'sr04';
  boardPin: string;
  last: boolean;
  rise: number;
  lastFall: number;
  lastRise: number;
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

function isNetLow(net: number | undefined): boolean {
  const signal = signalFor(net);
  return Boolean(signal && signal.low && !signal.high);
}

function isNetHigh(net: number | undefined): boolean {
  const signal = signalFor(net);
  return Boolean(signal && signal.high && !signal.low);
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

/**
 * The level actually presented to the sketch, i.e. the value the PIN register
 * would report. For output pins this is the driven level; for input pins it is
 * whatever the outside world (a sensor, a wire, a pull-up) has applied.
 */
function readPinLevel(pin: string): boolean {
  if (!cpu || !ports) return false;
  const mapping = UNO_GPIO[pin];
  if (!mapping) return false;
  const config_ = portConfigs[mapping.port];
  const ddr = cpu.data[config_.DDR];
  if (ddr & (1 << mapping.bit)) {
    const state = ports[mapping.port].pinState(mapping.bit);
    return state === PinState.High;
  }
  return (cpu.data[config_.PIN] & (1 << mapping.bit)) !== 0;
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

/**
 * Signals contributed by the board rails and by the sensors on the bench.
 * These only change when the wiring or a part property changes, so they can be
 * cached while the CPU is running.
 */
function computeStaticSignals(): Map<number, NetSignal> {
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

  if (config && netlist) {
    for (const part of config.parts) {
      const definition = PART_DEFS[part.type];
      if (!definition) continue;
      const sim = definition.sim;
      const props = propertiesOf(part.id);

      if (sim.kind === 'analog-sensor') {
        const level = clamp(Number(props.level ?? 50), 0, 100) / 100;
        const voltage = level * 5;
        const outNet = getNet(netlist, part.id, sim.outPin);
        ensure(outNet).voltage = voltage;
        if (sim.digitalPin) {
          const active = level * 100 >= Number(props.threshold ?? 50);
          const high = sim.invertDigital ? !active : active;
          const digitalNet = getNet(netlist, part.id, sim.digitalPin);
          if (high) ensure(digitalNet).high = true;
          else ensure(digitalNet).low = true;
        }
      }

      if (sim.kind === 'digital-sensor') {
        const active = Boolean(props.active);
        const high = sim.activeHigh ? active : !active;
        const outNet = getNet(netlist, part.id, sim.outPin);
        if (high) ensure(outNet).high = true;
        else ensure(outNet).low = true;
      }

      if (sim.kind === 'heartbeat') {
        const bpm = clamp(Number(props.bpm ?? 72), 30, 200);
        const period = (60 / bpm) * CPU_HZ;
        const phase = (cpu?.cycles ?? 0) % period;
        const high = phase < period * 0.12;
        const outNet = getNet(netlist, part.id, sim.outPin);
        if (high) ensure(outNet).high = true;
        else ensure(outNet).low = true;
      }

      if (sim.kind === 'pot') {
        const value = clamp(Number(props.value ?? sim.max / 2), 0, sim.max);
        const voltage = (value / sim.max) * 5;
        ensure(getNet(netlist, part.id, 'SIG')).voltage = voltage;
      }

      if (sim.kind === 'joystick') {
        const x = clamp(Number(props.x ?? 0), -1, 1);
        const y = clamp(Number(props.y ?? 0), -1, 1);
        ensure(getNet(netlist, part.id, 'HORZ')).voltage = ((x + 1) / 2) * 5;
        ensure(getNet(netlist, part.id, 'VERT')).voltage = ((y + 1) / 2) * 5;
      }
    }
  }

  return signals;
}

/** Combine the cached static signal of a net with the MCU pin states on it. */
function mergeNetSignal(net: number): NetSignal {
  const merged: NetSignal = { low: false, high: false, voltage: null };
  const base = staticSignals.get(net);
  if (base) {
    merged.low = base.low;
    merged.high = base.high;
    merged.voltage = base.voltage;
  }
  if (ports) {
    for (const pin of boardPinsByNet.get(net) ?? []) {
      const mapping = UNO_GPIO[pin];
      if (!mapping) continue;
      const state = ports[mapping.port].pinState(mapping.bit);
      if (state === PinState.High) merged.high = true;
      else if (state === PinState.Low) merged.low = true;
    }
  }
  return merged;
}

/**
 * Apply the weak bias created by a resistor. A real driver always wins over a
 * pull-up / pull-down, so the bias is only used on nets nothing else drives.
 */
function applyPullToSignal(net: number, signal: NetSignal): void {
  if (!netlist) return;
  const pull = netlist.pulls.get(net);
  if (!pull) return;
  if (signal.high || signal.low) return;
  if (pull.up && pull.down) {
    const up = pull.upOhms;
    const down = pull.downOhms;
    signal.voltage = up && down ? (5 * down) / (up + down) : 2.5;
  } else if (pull.up) {
    signal.high = true;
  } else if (pull.down) {
    signal.low = true;
  }
}

function rebuildNetSignals(): void {
  if (!netlist) return;
  const rebuilt = new Map<number, NetSignal>();
  for (const net of netlist.endpoints.keys()) {
    const signal = mergeNetSignal(net);
    applyPullToSignal(net, signal);
    rebuilt.set(net, signal);
  }
  netSignals = rebuilt;
}

/** Recompute a single net, e.g. after one of its MCU pins changed state. */
function refreshNet(net: number): void {
  if (!netlist) return;
  const signal = mergeNetSignal(net);
  applyPullToSignal(net, signal);
  netSignals.set(net, signal);
}

/**
 * Push the level of a net onto every Uno input pin that sits on it. This is
 * what makes a wire between two MCU pins behave like a wire instead of a
 * one-frame-late copy.
 */
function applyPinInput(pin: string, net: number): void {
  if (!cpu || !ports || !netlist || !config) return;
  if (externalDrivenPins.has(pin)) return;
  const mapping = UNO_GPIO[pin];
  if (!mapping) return;
  const portConfig = portConfigs[mapping.port];
  const ddr = cpu.data[portConfig.DDR];
  if (ddr & (1 << mapping.bit)) return;

  const signal = netSignals.get(net);
  let value: boolean;
  if (net === groundNet) {
    value = false;
  } else if (signal?.low && !signal.high) {
    value = false;
  } else if (signal?.high) {
    value = true;
  } else if (signal?.voltage !== null && signal?.voltage !== undefined) {
    value = signal.voltage >= 2.5;
  } else {
    // Nothing drives the net: the internal pull-up decides, otherwise the pin
    // floats low.
    const port = cpu.data[portConfig.PORT];
    value = (port & (1 << mapping.bit)) !== 0;
  }

  if (lastInputs.get(pin) === value) return;
  lastInputs.set(pin, value);
  ports[mapping.port].setPin(mapping.bit, value);
}

function applyInputsForNet(net: number): void {
  for (const pin of boardPinsByNet.get(net) ?? []) {
    applyPinInput(pin, net);
  }
}

function applyAllInputs(): void {
  if (!netlist) return;
  for (const net of netlist.endpoints.keys()) {
    applyInputsForNet(net);
  }
}

function computeAcquisition(): void {
  if (!netlist || !config || !adc) return;
  for (let channel = 0; channel < 6; channel++) {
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
    lastRise: 0,
    bits: [],
  });
}

function rebuildWatches(): void {
  clearWatches();
  ledDrives = new Map();
  sampledPins = new Set();
  if (!config || !netlist) return;
  for (const part of config.parts) {
    const definition = PART_DEFS[part.type];
    if (!definition) continue;
    const sim = definition.sim;

    if (sim.kind === 'servo') {
      addWatch(part.id, 'servo', boardPinForNet(getNet(netlist, part.id, 'PWM')));
    }

    if (sim.kind === 'led') {
      const anodePin = boardPinForNet(getNet(netlist, part.id, 'A'));
      const cathodePin = boardPinForNet(getNet(netlist, part.id, 'C'));
      ledDrives.set(part.id, { anodePin, cathodePin });
      if (anodePin) sampledPins.add(anodePin);
      if (cathodePin) sampledPins.add(cathodePin);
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
      controller.attach(netlist, part.id, config.boardId, readPinLevel);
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

function rebuildNetIndex(): void {
  boardPinsByNet = new Map();
  boardPinByPortBit = new Map();
  if (!netlist || !config) return;
  for (const [pin, mapping] of Object.entries(UNO_GPIO)) {
    boardPinByPortBit.set(`${mapping.port}${mapping.bit}`, pin);
    const net = getNet(netlist, config.boardId, pin);
    if (net === undefined) continue;
    const list = boardPinsByNet.get(net);
    if (list) list.push(pin);
    else boardPinsByNet.set(net, [pin]);
  }
}

/**
 * A relay's changeover contacts follow the coil, so the netlist has to be
 * rebuilt whenever the coil is energised or released.
 */
function updateRelayStates(): boolean {
  if (!config || !netlist) return false;
  let changed = false;
  for (const part of config.parts) {
    if (PART_DEFS[part.type]?.sim.kind !== 'relay') continue;
    const coil1 = voltageOf(getNet(netlist, part.id, 'COIL1'));
    const coil2 = voltageOf(getNet(netlist, part.id, 'COIL2'));
    const energized =
      (coil1 !== null && coil1 > 2) && (coil2 === null || coil2 < 1.2);
    const previous = relayStates.get(part.id) ?? false;
    if (previous !== energized) {
      relayStates.set(part.id, energized);
      changed = true;
    }
  }
  return changed;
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
    joystickButtons,
    energizedRelays: new Set(
      [...relayStates.entries()].filter(([, on]) => on).map(([id]) => id),
    ),
  });
  groundNet = getNet(netlist, config.boardId, 'GND.1');
  powerNets = new Set(
    ['5V', '3.3V']
      .map((pin) => getNet(netlist as Netlist, config!.boardId, pin))
      .filter((net): net is number => net !== undefined),
  );
  lastInputs = new Map();
  rebuildNetIndex();
  rebuildWatches();
  staticSignals = computeStaticSignals();
  rebuildNetSignals();
  applyAllInputs();
  computeAcquisition();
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
    // A low period longer than 50 us is the reset / latch code.
    if (watch.lastRise > 0 && cpu.cycles - watch.lastRise > NEOPIXEL_RESET_CYCLES) {
      watch.bits = [];
    }
    watch.lastRise = cpu.cycles;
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
      const angle = clamp(
        ((micros - LCD_SERVO_MIN_US) / (LCD_SERVO_MAX_US - LCD_SERVO_MIN_US)) * 180,
        0,
        180,
      );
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
  // DHT22 payload: 10-bit humidity, 10-bit temperature, 8-bit checksum.
  const humidityRaw = clamp(Math.round(humidity * 10), 0, 1000);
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
      const anodeNet = getNet(netlist, part.id, 'A');
      const cathodeNet = getNet(netlist, part.id, 'C');
      const drive = ledDrives.get(part.id);
      let target = 0;
      let direct = false;
      if (drive?.anodePin) {
        direct = true;
        const on = dutyOfPin(drive.anodePin);
        const off = drive.cathodePin ? dutyOfPin(drive.cathodePin) : 0;
        const sinkReady = drive.cathodePin ? false : isNetLow(cathodeNet);
        target = sinkReady ? on * (1 - off) : 0;
      } else if (drive?.cathodePin) {
        direct = true;
        const off = dutyOfPin(drive.cathodePin);
        const sourceReady = isNetHigh(anodeNet);
        target = sourceReady ? 1 - off : 0;
      } else {
        const anode = voltageOf(anodeNet);
        const cathode = voltageOf(cathodeNet);
        target = anode !== null && cathode !== null && anode > 1.8 && cathode < 1.2 ? 1 : 0;
      }
      if (direct) {
        // The sampled duty already is an average, so use it as-is.
        lastLedBrightness.set(part.id, target);
      } else {
        const previous = lastLedBrightness.get(part.id) ?? 0;
        const brightness = previous * 0.35 + target * 0.65;
        const visual = Math.abs(brightness - previous) < 0.004 ? previous : brightness;
        lastLedBrightness.set(part.id, visual);
        target = visual;
      }
      state.leds[part.id] = {
        on: target > 0.03,
        brightness: target < 0.02 ? 0 : Math.min(1, target),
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
      const energized = relayStates.get(part.id) ?? false;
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

const serialDecoder = new TextDecoder('utf-8');

function decodeSerialBytes(): void {
  if (serialBytes.length === 0) return;
  const chunk = new Uint8Array(serialBytes);
  serialBytes = [];
  serialBuffer += serialDecoder.decode(chunk, { stream: true });
  if (serialBuffer.length > 4096) flushSerial();
}

function flushSerial(): void {
  decodeSerialBytes();
  if (!serialBuffer) return;
  post({ type: 'serial', text: serialBuffer });
  serialBuffer = '';
}

function sampleOutputs(): void {
  dutyCounter.sample(sampledPins, readBoardPin);
}

function dutyOfPin(pin: string): number {
  return dutyCounter.duty(pin);
}

/**
 * Re-evaluate the nets touched by a port write and push the new levels onto
 * the input pins. Without this a wire between two MCU pins would only carry
 * its value from the previous animation frame.
 */
function propagatePortChanges(port: AvrPortName, mask: number): void {
  if (!netlist || !config) return;
  for (let bit = 0; bit < 8; bit++) {
    if ((mask & (1 << bit)) === 0) continue;
    const pin = boardPinByPortBit.get(`${port}${bit}`);
    if (!pin) continue;
    const net = getNet(netlist, config.boardId, pin);
    if (net === undefined) continue;
    refreshNet(net);
    applyInputsForNet(net);
  }
}

function step(): void {
  if (!cpu) return;
  try {
    dutyCounter.reset();
    const target = cpu.cycles + CYCLES_PER_TICK;
    let executed = 0;
    lastSampleCycle = cpu.cycles;
    // Run on CPU cycles, not on instruction count: AVR instructions take one,
    // two or more cycles, so counting instructions would run the clock fast.
    while (cpu.cycles < target && executed < MAX_INSTRUCTIONS_PER_TICK) {
      avrInstruction(cpu);
      cpu.tick();
      executed += 1;
      if (cpu.cycles - lastSampleCycle >= SAMPLE_INTERVAL_CYCLES) {
        lastSampleCycle = cpu.cycles;
        sampleOutputs();
      }
    }
    sampleOutputs();

    staticSignals = computeStaticSignals();
    rebuildNetSignals();
    if (updateRelayStates()) {
      // The relay contacts moved, so the wiring has to be rebuilt.
      recomputeNets();
    } else {
      applyAllInputs();
      computeAcquisition();
    }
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
  joystickButtons = new Set();
  serialBuffer = '';
  serialBytes = [];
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
    serialBytes.push(byte);
    if (serialBytes.length >= 256) decodeSerialBytes();
  };

  const ddrState: Record<AvrPortName, number> = { B: 0, C: 0, D: 0 };
  for (const [name, port] of Object.entries(ports) as [AvrPortName, AVRIOPort][]) {
    port.addListener((newValue: number, prevValue: number) => {
      scanEdges();
      const ddr = cpu ? cpu.data[portConfigs[name].DDR] : 0;
      const ddrChanged = ddr !== ddrState[name];
      ddrState[name] = ddr;
      let mask = (newValue ^ prevValue) & 0xff;
      if (ddrChanged) mask |= 0xff;
      if (mask) propagatePortChanges(name, mask);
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
  if (message.type === 'joystick') {
    if (message.pressed) joystickButtons.add(message.partId);
    else joystickButtons.delete(message.partId);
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