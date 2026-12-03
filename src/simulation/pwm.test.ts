import { describe, expect, it } from 'vitest';
import { DutyCounter } from './pwm';

describe('DutyCounter', () => {
  it('reports zero before any sample is taken', () => {
    const counter = new DutyCounter();
    expect(counter.duty('9')).toBe(0);
    expect(counter.sampleCount).toBe(0);
  });

  it('measures a fully high pin as one', () => {
    const counter = new DutyCounter();
    for (let i = 0; i < 100; i++) counter.sample(['9'], () => true);
    expect(counter.duty('9')).toBe(1);
    expect(counter.sampleCount).toBe(100);
  });

  it('measures a fully low pin as zero', () => {
    const counter = new DutyCounter();
    for (let i = 0; i < 100; i++) counter.sample(['9'], () => false);
    expect(counter.duty('9')).toBe(0);
  });

  it('averages a half duty cycle', () => {
    const counter = new DutyCounter();
    for (let i = 0; i < 100; i++) counter.sample(['9'], () => i % 2 === 0);
    expect(counter.duty('9')).toBeCloseTo(0.5, 5);
  });

  it('measures a quarter duty cycle, the usual analogWrite value', () => {
    const counter = new DutyCounter();
    for (let i = 0; i < 128; i++) counter.sample(['9'], () => i < 32);
    expect(counter.duty('9')).toBeCloseTo(0.25, 5);
  });

  it('keeps each pin separate', () => {
    const counter = new DutyCounter();
    counter.sample(['8', '9'], (pin) => pin === '8');
    counter.sample(['8', '9'], (pin) => pin === '9');
    expect(counter.duty('8')).toBe(0.5);
    expect(counter.duty('9')).toBe(0.5);
    expect(counter.duty('10')).toBe(0);
  });

  it('forgets the previous frame when it is reset', () => {
    const counter = new DutyCounter();
    for (let i = 0; i < 10; i++) counter.sample(['9'], () => true);
    expect(counter.duty('9')).toBe(1);
    counter.reset();
    expect(counter.duty('9')).toBe(0);
    expect(counter.sampleCount).toBe(0);
    for (let i = 0; i < 10; i++) counter.sample(['9'], () => false);
    expect(counter.duty('9')).toBe(0);
  });

  it('never leaves the 0..1 range', () => {
    const counter = new DutyCounter();
    for (let i = 0; i < 37; i++) counter.sample(['9'], () => true);
    const duty = counter.duty('9');
    expect(duty).toBeGreaterThanOrEqual(0);
    expect(duty).toBeLessThanOrEqual(1);
  });
});
