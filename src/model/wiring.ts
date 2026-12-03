import type { Project } from './types';
import { PART_DEFS } from './parts';
import { isGroundPin, isPowerPin } from '../board/uno';

export type WiringSeverity = 'error' | 'warning';

export interface WiringIssue {
  id: string;
  severity: WiringSeverity;
  message: string;
  /** Part the issue belongs to, when it is about a single part. */
  partId?: string;
}

/** Parts that need a supply and a ground to do anything useful. */
const NEEDS_SUPPLY = new Set(['VCC', 'V+', 'VDD', 'VIN']);

/**
 * Look for the mistakes that make a bench behave oddly: a short across the
 * supply, a module without power, a module without ground.
 *
 * This is a static check on the wiring, so it is cheap enough to run on every
 * project change.
 */
export function wiringIssues(project: Project): WiringIssue[] {
  const issues: WiringIssue[] = [];
  const boardId = project.board.id;

  const groundNets = new Set<string>();
  const powerNets = new Set<string>();
  const partPins = new Map<string, Set<string>>();

  for (const part of project.parts) {
    partPins.set(part.id, new Set(PART_DEFS[part.type]?.pins ?? []));
  }

  // Union-find over the wires, so we can tell which pins share a node.
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    if (!parent.has(key)) parent.set(key, key);
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root) as string;
    let current = key;
    while (parent.get(current) !== root) {
      const next = parent.get(current) as string;
      parent.set(current, root);
      current = next;
    }
    return root;
  };
  const union = (a: string, b: string): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootB, rootA);
  };
  const key = (part: string, pin: string) => `${part}\u0000${pin}`;

  for (const pin of PART_DEFS['arduino-uno'].pins) find(key(boardId, pin));
  for (const [partId, pins] of partPins) {
    for (const pin of pins) find(key(partId, pin));
  }
  for (const wire of project.wires) {
    union(key(wire.from.part, wire.from.pin), key(wire.to.part, wire.to.pin));
  }
  for (const pin of ['GND.1', 'GND.2', 'GND.3']) union(key(boardId, pin), key(boardId, 'GND.1'));

  for (const wire of project.wires) {
    for (const endpoint of [wire.from, wire.to]) {
      if (endpoint.part !== boardId) continue;
      if (isGroundPin(endpoint.pin)) groundNets.add(find(key(endpoint.part, endpoint.pin)));
      if (isPowerPin(endpoint.pin)) powerNets.add(find(key(endpoint.part, endpoint.pin)));
    }
  }

  // A short between the supply rails.
  for (const net of powerNets) {
    if (groundNets.has(net)) {
      issues.push({
        id: `short-${net}`,
        severity: 'error',
        message: '5 V and GND are wired together — that is a short circuit.',
      });
      break;
    }
  }
  for (const net of groundNets) {
    if (powerNets.has(net)) break;
  }

  // Modules that are missing power or ground.
  for (const part of project.parts) {
    const definition = PART_DEFS[part.type];
    if (!definition) continue;
    const pins = definition.pins;
    const hasSupplyPin = pins.some((pin) => NEEDS_SUPPLY.has(pin));
    const hasGroundPin = pins.some((pin) => pin === 'GND' || pin === 'VSS');
    if (!hasSupplyPin && !hasGroundPin) continue;

    let powered = false;
    let grounded = false;
    for (const pin of pins) {
      const net = find(key(part.id, pin));
      if (powerNets.has(net)) powered = true;
      if (groundNets.has(net)) grounded = true;
    }

    if (hasSupplyPin && !powered) {
      issues.push({
        id: `power-${part.id}`,
        severity: 'warning',
        partId: part.id,
        message: `${definition.label} is not connected to 5 V.`,
      });
    }
    if (hasGroundPin && !grounded) {
      issues.push({
        id: `ground-${part.id}`,
        severity: 'warning',
        partId: part.id,
        message: `${definition.label} is not connected to GND.`,
      });
    }
  }

  // Wires that point at a pin that no longer exists.
  for (const wire of project.wires) {
    for (const [side, endpoint] of [
      ['from', wire.from],
      ['to', wire.to],
    ] as const) {
      const known =
        endpoint.part === boardId
          ? PART_DEFS['arduino-uno'].pins.includes(endpoint.pin)
          : partPins.get(endpoint.part)?.has(endpoint.pin) ?? false;
      if (!known) {
        issues.push({
          id: `wire-${wire.id}-${side}`,
          severity: 'error',
          message: `A wire points at "${endpoint.pin}", which is not a pin on that part.`,
        });
      }
    }
  }

  return issues;
}
