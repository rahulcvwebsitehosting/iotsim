import { describe, expect, it } from 'vitest';
import { PART_DEFS } from './parts';
import { parseProject } from './project';
import { SAMPLES, samplesForPart, type Sample } from './samples';

function wiresOf(sample: Sample): ReturnType<Sample['create']>['wires'] {
  return sample.create().wires;
}

describe('sample catalogue', () => {
  it('ships a sample for every catalogue part', () => {
    expect(SAMPLES.length).toBeGreaterThanOrEqual(200);
    const covered = new Set(SAMPLES.map((sample) => sample.partType));
    const missing = Object.keys(PART_DEFS).filter((type) => !covered.has(type));
    expect(missing).toEqual([]);
  });

  it('gives every sample a unique id', () => {
    const ids = SAMPLES.map((sample) => sample.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('describes each sample with the part it is built around', () => {
    for (const sample of SAMPLES) {
      const def = PART_DEFS[sample.partType];
      expect(def, `sample ${sample.id} points at ${sample.partType}`).toBeDefined();
      expect(sample.partLabel).toBe(def.label);
      expect(sample.category).toBe(def.category);
      expect(sample.fidelity).toBe(def.fidelity);
      expect(sample.name.trim().length).toBeGreaterThan(0);
      expect(sample.description.trim().length).toBeGreaterThan(0);
    }
  });

  it('loads every sample through the project schema', () => {
    const failures: string[] = [];
    for (const sample of SAMPLES) {
      const project = sample.create();
      const result = parseProject(project);
      if (!result.ok) failures.push(`${sample.id}: ${result.error}`);
    }
    expect(failures).toEqual([]);
  });

  it('writes a real sketch for every sample', () => {
    for (const sample of SAMPLES) {
      const { sketch } = sample.create();
      expect(sketch.trim().length, sample.id).toBeGreaterThan(0);
      expect(sketch, sample.id).toContain('void setup(');
      expect(sketch, sample.id).toContain('void loop(');
    }
  });

  it('only wires pins that exist on the board or the part', () => {
    const failures: string[] = [];
    const boardPins = new Set(PART_DEFS['arduino-uno'].pins);
    for (const sample of SAMPLES) {
      const project = sample.create();
      const partPins = new Map<string, Set<string>>(
        project.parts.map((part) => [part.id, new Set(PART_DEFS[part.type].pins)]),
      );
      for (const wire of project.wires) {
        for (const endpoint of [wire.from, wire.to]) {
          const pins =
            endpoint.part === project.board.id ? boardPins : partPins.get(endpoint.part);
          if (!pins) failures.push(`${sample.id}: wire ${wire.id} has no part ${endpoint.part}`);
          else if (!pins.has(endpoint.pin)) {
            failures.push(`${sample.id}: wire ${wire.id} has no pin ${endpoint.part}.${endpoint.pin}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('never joins two endpoints twice', () => {
    for (const sample of SAMPLES) {
      const seen = new Set<string>();
      for (const wire of wiresOf(sample)) {
        const forward = `${wire.from.part}.${wire.from.pin}>${wire.to.part}.${wire.to.pin}`;
        const backward = `${wire.to.part}.${wire.to.pin}>${wire.from.part}.${wire.from.pin}`;
        expect(seen.has(forward) || seen.has(backward), `${sample.id} repeats ${forward}`).toBe(
          false,
        );
        seen.add(forward);
      }
    }
  });

  it('keeps every part inside the bench and every wire under the limits', () => {
    for (const sample of SAMPLES) {
      const project = sample.create();
      expect(project.parts.length, sample.id).toBeLessThanOrEqual(250);
      expect(project.wires.length, sample.id).toBeLessThanOrEqual(600);
      for (const part of project.parts) {
        expect(part.x, `${sample.id} / ${part.id}`).toBeGreaterThanOrEqual(0);
        expect(part.y, `${sample.id} / ${part.id}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('spreads the catalogue across levels and categories', () => {
    const levels = new Set(SAMPLES.map((sample) => sample.level));
    expect([...levels].sort()).toEqual(['advanced', 'everyday', 'starter']);
    const categories = new Set(SAMPLES.map((sample) => sample.category));
    expect(categories.size).toBeGreaterThanOrEqual(8);
  });

  it('filters by part type', () => {
    const led = samplesForPart('wokwi-led');
    expect(led.length).toBeGreaterThan(0);
    expect(led.every((sample) => sample.partType === 'wokwi-led')).toBe(true);
    expect(samplesForPart('no-such-part')).toEqual([]);
  });
});
