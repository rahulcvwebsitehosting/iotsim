import type { PartEndpoint, PartType, PropertyValue } from './types';
import { PART_DEFS } from './parts';

export interface NetPart {
  id: string;
  type: PartType;
  properties?: Record<string, PropertyValue>;
}

export interface NetWire {
  from: PartEndpoint;
  to: PartEndpoint;
}

/**
 * Weak bias applied to a net by a resistor.
 *
 * `up` means the net is pulled towards 5 V (a resistor to a positive rail),
 * `down` means it is pulled towards 0 V (a resistor to ground). When both are
 * present the net sits between two resistors, i.e. a potential divider.
 */
export interface PullSpec {
  up: boolean;
  down: boolean;
  /** Resistance of the pull-up resistor in ohms, when it is known. */
  upOhms?: number;
  /** Resistance of the pull-down resistor in ohms, when it is known. */
  downOhms?: number;
}

export interface NetInput {
  boardId: string;
  parts: NetPart[];
  wires: NetWire[];
  pressedButtons?: ReadonlySet<string>;
  pressedKeys?: ReadonlySet<string>;
  joystickButtons?: ReadonlySet<string>;
  /** Ids of relays whose coil is currently energised. */
  energizedRelays?: ReadonlySet<string>;
}

export interface Netlist {
  /** Number of electrical nets. */
  count: number;
  /** endpoint key (`partId:pin`) -> net id. */
  netOf: Map<string, number>;
  /** net id -> endpoints on that net. */
  endpoints: Map<number, PartEndpoint[]>;
  /** net id -> weak bias created by a resistor. */
  pulls: Map<number, PullSpec>;
}

const GROUND_PINS = ['GND.1', 'GND.2', 'GND.3'];
const POSITIVE_RAILS = ['5V', '3.3V'];

/**
 * Separator between the part id and the pin name. A NUL byte cannot appear in
 * an id or a pin name, so `partId:pin` keys can never collide.
 */
const KEY_SEPARATOR = '\u0000';

export function endpointKey(partId: string, pin: string): string {
  return `${partId}${KEY_SEPARATOR}${pin}`;
}

class UnionFind {
  private parent = new Map<string, string>();

  add(key: string): void {
    if (!this.parent.has(key)) this.parent.set(key, key);
  }

  find(key: string): string {
    this.add(key);
    let root = key;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root) as string;
    }
    let current = key;
    while (this.parent.get(current) !== root) {
      const next = this.parent.get(current) as string;
      this.parent.set(current, root);
      current = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent.set(rootB, rootA);
  }
}

function addPartPins(uf: UnionFind, partId: string, type: PartType): void {
  const definition = PART_DEFS[type];
  if (!definition) return;
  for (const pin of definition.pins) {
    uf.add(endpointKey(partId, pin));
  }
}

/**
 * Connections that exist inside a part and never change (buttons, switches,
 * DIP switches, keypad matrix, joystick, relay contacts).
 *
 * Resistors are deliberately excluded: they are handled separately because a
 * resistor that touches a power rail is a pull-up / pull-down, not a wire.
 */
function buildInternalConnections(uf: UnionFind, input: NetInput): void {
  const { boardId, parts, pressedButtons, pressedKeys, joystickButtons, energizedRelays } =
    input;
  const key = endpointKey;

  // The Uno's three GND header pins are the same electrical node.
  uf.union(key(boardId, 'GND.1'), key(boardId, 'GND.2'));
  uf.union(key(boardId, 'GND.2'), key(boardId, 'GND.3'));
  // A4/A5 duplicate header pins share the same MCU pin.
  uf.union(key(boardId, 'A4'), key(boardId, 'A4.2'));
  uf.union(key(boardId, 'A5'), key(boardId, 'A5.2'));

  for (const part of parts) {
    const definition = PART_DEFS[part.type];
    if (!definition) continue;
    const sim = definition.sim;

    if (sim.kind === 'button') {
      // Tactile switch: each pair of legs on a side is internally joined.
      uf.union(key(part.id, '1.l'), key(part.id, '2.l'));
      uf.union(key(part.id, '1.r'), key(part.id, '2.r'));
      if (pressedButtons?.has(part.id)) {
        uf.union(key(part.id, '1.l'), key(part.id, '1.r'));
      }
    }

    if (sim.kind === 'switch') {
      const position = Number(part.properties?.position ?? 0);
      uf.union(key(part.id, '2'), key(part.id, position >= 1 ? '3' : '1'));
    }

    if (sim.kind === 'dip8') {
      const values = String(part.properties?.values ?? '00000000');
      for (let index = 0; index < 8; index++) {
        if (values[index] === '1') {
          uf.union(key(part.id, `${index + 1}a`), key(part.id, `${index + 1}b`));
        }
      }
    }

    if (sim.kind === 'keypad' && pressedKeys) {
      for (const pressed of pressedKeys) {
        const [partId, row, column] = pressed.split(':');
        if (partId !== part.id) continue;
        uf.union(key(part.id, row), key(part.id, column));
      }
    }

    if (sim.kind === 'joystick') {
      // The joystick's push switch closes between SEL and its own GND pin.
      const pressed = joystickButtons?.has(part.id) || Boolean(part.properties?.pressed);
      if (pressed) uf.union(key(part.id, 'SEL'), key(part.id, 'GND'));
    }

    if (sim.kind === 'relay') {
      // Changeover contacts: the common pole follows the coil.
      const energized = energizedRelays?.has(part.id) ?? false;
      for (const pole of ['1', '2']) {
        const common = key(part.id, `P${pole}`);
        uf.union(common, key(part.id, energized ? `NO${pole}` : `NC${pole}`));
      }
    }
  }
}

interface ResistorPull {
  /** Junction (union-find root) that receives the bias. */
  target: string;
  direction: 'up' | 'down';
  /** Resistance of the resistor in ohms, when it is known. */
  ohms?: number;
}

/** Parse a resistance such as `"220"` or `"10k"` into ohms. */
function parseOhms(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const match = /^\s*([0-9]*\.?[0-9]+)\s*([kKmMrR]?)\s*(?:[oO][hHmM]?|Ω)?\s*$/.exec(value);
  if (!match) return undefined;
  const amount = Number.parseFloat(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  const suffix = match[2].toLowerCase();
  if (suffix === 'k') return amount * 1_000;
  if (suffix === 'm') return amount * 1_000_000;
  return amount;
}

/**
 * Decide what every resistor does.
 *
 * A resistor whose far end sits on a power rail is a pull-up / pull-down and
 * must NOT short that rail to the signal it feeds. A resistor that joins two
 * signal nodes stays a series link so current can still flow through it.
 */
function classifyResistors(
  uf: UnionFind,
  parts: NetPart[],
  boardId: string,
): { pulls: ResistorPull[]; series: string[] } {
  const key = endpointKey;
  const groundRoots = new Set(
    GROUND_PINS.map((pin) => uf.find(key(boardId, pin))),
  );
  const positiveRoots = new Set(
    POSITIVE_RAILS.map((pin) => uf.find(key(boardId, pin))),
  );

  const pulls: ResistorPull[] = [];
  const series: string[] = [];

  for (const part of parts) {
    if (PART_DEFS[part.type]?.sim.kind !== 'resistor') continue;
    const pinA = key(part.id, '1');
    const pinB = key(part.id, '2');
    const rootA = uf.find(pinA);
    const rootB = uf.find(pinB);
    if (rootA === rootB) continue;
    const ohms = parseOhms(part.properties?.value);

    const aIsGround = groundRoots.has(rootA);
    const bIsGround = groundRoots.has(rootB);
    const aIsPositive = positiveRoots.has(rootA);
    const bIsPositive = positiveRoots.has(rootB);

    if (aIsGround && !bIsGround && !bIsPositive) {
      pulls.push({ target: rootB, direction: 'down', ohms });
      continue;
    }
    if (bIsGround && !aIsGround && !aIsPositive) {
      pulls.push({ target: rootA, direction: 'down', ohms });
      continue;
    }
    if (aIsPositive && !bIsPositive && !bIsGround) {
      pulls.push({ target: rootB, direction: 'up', ohms });
      continue;
    }
    if (bIsPositive && !aIsPositive && !aIsGround) {
      pulls.push({ target: rootA, direction: 'up', ohms });
      continue;
    }
    // Both ends on rails (a load across the supply) or neither end on a rail:
    // keep it as a plain series link.
    series.push(pinA);
    series.push(pinB);
  }

  return { pulls, series };
}

function mergePulls(
  uf: UnionFind,
  pulls: ResistorPull[],
): Map<string, PullSpec> {
  const merged = new Map<string, PullSpec>();
  for (const pull of pulls) {
    const root = uf.find(pull.target);
    const existing = merged.get(root);
    if (!existing) {
      merged.set(root, {
        up: pull.direction === 'up',
        down: pull.direction === 'down',
        ...(pull.direction === 'up' ? { upOhms: pull.ohms } : { downOhms: pull.ohms }),
      });
      continue;
    }
    if (pull.direction === 'up') {
      existing.up = true;
      existing.upOhms = pull.ohms ?? existing.upOhms;
    } else {
      existing.down = true;
      existing.downOhms = pull.ohms ?? existing.downOhms;
    }
  }
  return merged;
}

export function buildNets(input: NetInput): Netlist {
  const uf = new UnionFind();
  const { boardId, parts, wires } = input;

  addPartPins(uf, boardId, 'arduino-uno');
  for (const part of parts) addPartPins(uf, part.id, part.type);

  for (const wire of wires) {
    uf.union(endpointKey(wire.from.part, wire.from.pin), endpointKey(wire.to.part, wire.to.pin));
  }

  buildInternalConnections(uf, input);

  // Resistors: a rail-connected resistor becomes a pull, everything else is a
  // series link that keeps the signal path intact.
  const { pulls, series } = classifyResistors(uf, parts, boardId);
  for (let index = 0; index < series.length; index += 2) {
    uf.union(series[index], series[index + 1]);
  }
  const pullByRoot = mergePulls(uf, pulls);

  const rootToNet = new Map<string, number>();
  const netOf = new Map<string, number>();
  const endpoints = new Map<number, PartEndpoint[]>();
  const netPulls = new Map<number, PullSpec>();
  const partsById = new Map(parts.map((part) => [part.id, part]));

  const record = (partId: string, pin: string): void => {
    const key = endpointKey(partId, pin);
    const root = uf.find(key);
    let net = rootToNet.get(root);
    if (net === undefined) {
      net = rootToNet.size;
      rootToNet.set(root, net);
      endpoints.set(net, []);
    }
    netOf.set(key, net);
    (endpoints.get(net) as PartEndpoint[]).push({ part: partId, pin });
    const pull = pullByRoot.get(root);
    if (pull) netPulls.set(net, pull);
  };

  for (const pin of PART_DEFS['arduino-uno'].pins) record(boardId, pin);
  for (const part of parts) {
    if (!partsById.has(part.id)) continue;
    const definition = PART_DEFS[part.type];
    if (!definition) continue;
    for (const pin of definition.pins) record(part.id, pin);
  }

  // Wires may reference pins that aren't in a part definition (older projects).
  for (const wire of wires) {
    for (const endpoint of [wire.from, wire.to]) {
      const key = endpointKey(endpoint.part, endpoint.pin);
      if (netOf.has(key)) continue;
      const root = uf.find(key);
      let net = rootToNet.get(root);
      if (net === undefined) {
        net = rootToNet.size;
        rootToNet.set(root, net);
        endpoints.set(net, []);
      }
      netOf.set(key, net);
      (endpoints.get(net) as PartEndpoint[]).push(endpoint);
    }
  }

  return { count: rootToNet.size, netOf, endpoints, pulls: netPulls };
}

export function getNet(netlist: Netlist, partId: string, pin: string): number | undefined {
  return netlist.netOf.get(endpointKey(partId, pin));
}

export function getPull(netlist: Netlist, partId: string, pin: string): PullSpec | undefined {
  const net = getNet(netlist, partId, pin);
  if (net === undefined) return undefined;
  return netlist.pulls.get(net);
}

export function areConnected(netlist: Netlist, a: PartEndpoint, b: PartEndpoint): boolean {
  const netA = getNet(netlist, a.part, a.pin);
  const netB = getNet(netlist, b.part, b.pin);
  return netA !== undefined && netA === netB;
}
