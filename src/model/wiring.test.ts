import { describe, expect, it } from 'vitest';
import { wiringIssues } from './wiring';
import { blinkExample } from './examples';
import type { Project } from './types';

function project(): Project {
  return blinkExample();
}

describe('wiring checks', () => {
  it('reports nothing for the stock example', () => {
    expect(wiringIssues(project())).toEqual([]);
  });

  it('spots a short between 5 V and ground', () => {
    const bench = project();
    bench.wires = [
      {
        id: 'w1',
        from: { part: bench.board.id, pin: '5V' },
        to: { part: bench.board.id, pin: 'GND.1' },
        color: '#22c55e',
      },
    ];
    const issues = wiringIssues(bench);
    expect(issues.some((issue) => issue.message.includes('short circuit'))).toBe(true);
  });

  it('warns when a module has no supply', () => {
    const bench = project();
    bench.parts = [
      ...bench.parts,
      {
        id: 'sensor-1',
        type: 'soil-moisture',
        x: 400,
        y: 100,
        rotation: 0,
        properties: {},
      },
    ];
    const issues = wiringIssues(bench);
    expect(
      issues.some((issue) => issue.partId === 'sensor-1' && issue.message.includes('5 V')),
    ).toBe(true);
  });

  it('flags a wire that points at an unknown pin', () => {
    const bench = project();
    bench.wires = [
      {
        id: 'w1',
        from: { part: bench.board.id, pin: '13' },
        to: { part: 'nobody', pin: 'A' },
        color: '#22c55e',
      },
    ];
    const issues = wiringIssues(bench);
    expect(issues.some((issue) => issue.severity === 'error')).toBe(true);
  });
});
