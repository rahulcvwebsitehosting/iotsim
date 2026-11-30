/// <reference lib="webworker" />

import {
  AVRUSART,
  AVRIOPort,
  AVRTimer,
  CPU,
  PinState,
  avrInstruction,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  usart0Config,
} from 'avr8js';
import { PART_DEFS } from '../model/parts';
import { UNO_GPIO, isGroundPin, isPowerPin, type AvrPortName } from '../board/uno';
import { buildNets, getNet, type Netlist } from '../model/nets';
import type { SimCommand, SimConfig, SimState } from './messages';

type WorkerScope = {
  postMessage: (message: unknown) => void;
  onmessage: ((event: MessageEvent<SimCommand>) => void) | null;
};

const scope = self as unknown as WorkerScope;

const CYCLES_PER_TICK = 256_000; // ~16 ms of simulated time at 16 MHz
const FLASH_WORDS = 0x8000;

let cpu: CPU | null = null;
let ports: Record<AvrPortName, AVRIOPort> | null = null;
let usart: AVRUSART | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let config: SimConfig | null = null;
let netlist: Netlist | null = null;
let groundNet: number | undefined;
let powerNets = new Set<number>();
let serialBuffer = '';
let lastStateText = '';
let pressedButtons = new Set<string>();

const portConfigs = { B: portBConfig, C: portCConfig, D: portDConfig };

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

function pinVoltage(net: number): 'high' | 'low' | 'float' {
  if (!netlist || !ports || !config) return 'float';
  if (net === groundNet) return 'low';
  if (powerNets.has(net)) return 'high';

  for (const endpoint of netlist.endpoints.get(net) ?? []) {
    if (endpoint.part !== config.boardId) continue;
    const mapping = UNO_GPIO[endpoint.pin];
    if (!mapping) continue;
    const state = ports[mapping.port].pinState(mapping.bit);
    if (state === PinState.High) return 'high';
    if (state === PinState.Low) return 'low';
  }
  return 'float';
}

function applyExternalInputs(): void {
  if (!cpu || !ports || !netlist || !config) return;

  for (const [pin, mapping] of Object.entries(UNO_GPIO)) {
    const net = getNet(netlist, config.boardId, pin);
    if (net === undefined) continue;
    const grounded = net === groundNet;
    const ddr = cpu.data[portConfigs[mapping.port].DDR];
    const isInput = (ddr & (1 << mapping.bit)) === 0;
    if (!isInput) continue;
    // External high by default so INPUT_PULLUP reads HIGH with nothing attached.
    ports[mapping.port].setPin(mapping.bit, !grounded);
  }
}

function recomputeNets(): void {
  if (!config) return;
  netlist = buildNets({
    boardId: config.boardId,
    parts: config.parts,
    wires: config.wires,
    pressedButtons,
  });
  groundNet = getNet(netlist, config.boardId, 'GND.1');
  powerNets = new Set(
    ['5V', '3.3V']
      .map((pin) => getNet(netlist as Netlist, config!.boardId, pin))
      .filter((net): net is number => net !== undefined),
  );
  applyExternalInputs();
}

function computeState(): SimState {
  const leds: SimState['leds'] = {};
  if (config && netlist) {
    for (const part of config.parts) {
      if (part.type !== 'wokwi-led') continue;
      const anode = getNet(netlist, part.id, 'A');
      const cathode = getNet(netlist, part.id, 'C');
      const on =
        anode !== undefined &&
        cathode !== undefined &&
        pinVoltage(anode) === 'high' &&
        pinVoltage(cathode) === 'low';
      leds[part.id] = { on, brightness: on ? 1 : 0 };
    }
  }
  const d13 = ports ? ports.B.pinState(5) === PinState.High : false;
  return { leds, d13 };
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

function step(): void {
  if (!cpu) return;
  try {
    for (let i = 0; i < CYCLES_PER_TICK; i++) {
      avrInstruction(cpu);
      cpu.tick();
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
  serialBuffer = '';
  lastStateText = '';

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

  usart = new AVRUSART(cpu, usart0Config, 16e6);
  usart.onByteTransmit = (byte: number) => {
    serialBuffer += String.fromCharCode(byte);
    if (serialBuffer.length > 4096) flushSerial();
  };

  for (const port of Object.values(ports)) {
    port.addListener(() => publishState());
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
  }
};

// Silence unused import warnings for helpers kept for future board power models.
void isGroundPin;
void isPowerPin;
void PART_DEFS;
