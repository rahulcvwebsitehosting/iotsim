import type { PartEndpoint, PartType } from './types';
import { PART_DEFS } from './parts';

export interface NetPart {
  id: string;
  type: PartType;
}

export interface NetWire {
  from: PartEndpoint;
  to: PartEndpoint;
}

export interface NetInput {
  boardId: string;
  parts: NetPart[];
  wires: NetWire[];
  pressedButtons?: ReadonlySet<string>;
}

export interface Netlist {
  /** Number of electrical nets. */
  count: number;
  /** endpoint key (`partId:pin`) -> net id. */
  netOf: Map<string, number>;
  /** net id -> endpoints on that net. */
  endpoints: Map<number, PartEndpoint[]>;
}

export function endpointKey(partId: string, pin: string): string {
  return `${partId}:${pin}`;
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
  for (const pin of PART_DEFS[type].pins) {
    uf.add(endpointKey(partId, pin));
  }
}

function buildInternalConnections(uf: UnionFind, input: NetInput): void {
  const { boardId, parts, pressedButtons } = input;
  const key = endpointKey;

  // The Uno's three GND header pins are the same electrical node.
  uf.union(key(boardId, 'GND.1'), key(boardId, 'GND.2'));
  uf.union(key(boardId, 'GND.2'), key(boardId, 'GND.3'));
  // A4/A5 duplicate header pins share the same MCU pin.
  uf.union(key(boardId, 'A4'), key(boardId, 'A4.2'));
  uf.union(key(boardId, 'A5'), key(boardId, 'A5.2'));

  for (const part of parts) {
    if (part.type === 'wokwi-resistor') {
      // A resistor is treated as a conductor for digital-logic nets.
      uf.union(key(part.id, '1'), key(part.id, '2'));
    }
    if (part.type === 'wokwi-pushbutton') {
      // Tactile switch: each pair of legs on a side is internally joined.
      uf.union(key(part.id, '1.l'), key(part.id, '2.l'));
      uf.union(key(part.id, '1.r'), key(part.id, '2.r'));
      if (pressedButtons?.has(part.id)) {
        uf.union(key(part.id, '1.l'), key(part.id, '1.r'));
      }
    }
  }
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

  const rootToNet = new Map<string, number>();
  const netOf = new Map<string, number>();
  const endpoints = new Map<number, PartEndpoint[]>();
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
  };

  for (const pin of PART_DEFS['arduino-uno'].pins) record(boardId, pin);
  for (const part of parts) {
    if (!partsById.has(part.id)) continue;
    for (const pin of PART_DEFS[part.type].pins) record(part.id, pin);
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

  return { count: rootToNet.size, netOf, endpoints };
}

export function getNet(netlist: Netlist, partId: string, pin: string): number | undefined {
  return netlist.netOf.get(endpointKey(partId, pin));
}

export function areConnected(netlist: Netlist, a: PartEndpoint, b: PartEndpoint): boolean {
  const netA = getNet(netlist, a.part, a.pin);
  const netB = getNet(netlist, b.part, b.pin);
  return netA !== undefined && netA === netB;
}
