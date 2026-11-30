import { describe, expect, it } from 'vitest';
import { areConnected, buildNets, getNet } from './nets';
import type { PartType } from './types';

const boardId = 'uno1';

describe('buildNets', () => {
  it('joins a pin through a resistor to an LED anode and GND to the cathode', () => {
    const nets = buildNets({
      boardId,
      parts: [
        { id: 'r1', type: 'wokwi-resistor' as PartType },
        { id: 'led1', type: 'wokwi-led' as PartType },
      ],
      wires: [
        {
          from: { part: boardId, pin: '13' },
          to: { part: 'r1', pin: '1' },
        },
        {
          from: { part: 'r1', pin: '2' },
          to: { part: 'led1', pin: 'A' },
        },
        {
          from: { part: 'led1', pin: 'C' },
          to: { part: boardId, pin: 'GND.2' },
        },
      ],
    });

    expect(
      areConnected(
        nets,
        { part: boardId, pin: '13' },
        { part: 'led1', pin: 'A' },
      ),
    ).toBe(true);
    expect(
      areConnected(
        nets,
        { part: 'led1', pin: 'C' },
        { part: boardId, pin: 'GND.1' },
      ),
    ).toBe(true);
    expect(getNet(nets, boardId, '13')).not.toBe(getNet(nets, 'led1', 'C'));
  });

  it('treats all Uno GND header pins as one node', () => {
    const nets = buildNets({ boardId, parts: [], wires: [] });
    expect(getNet(nets, boardId, 'GND.1')).toBe(getNet(nets, boardId, 'GND.3'));
    expect(getNet(nets, boardId, 'A4')).toBe(getNet(nets, boardId, 'A4.2'));
    expect(getNet(nets, boardId, 'A5')).toBe(getNet(nets, boardId, 'A5.2'));
  });

  it('connects a button across the switch only while it is pressed', () => {
    const input = {
      boardId,
      parts: [{ id: 'btn1', type: 'wokwi-pushbutton' as PartType }],
      wires: [
        {
          from: { part: boardId, pin: '2' },
          to: { part: 'btn1', pin: '1.l' },
        },
        {
          from: { part: 'btn1', pin: '2.r' },
          to: { part: boardId, pin: 'GND.1' },
        },
      ],
    };

    const released = buildNets(input);
    expect(
      areConnected(
        released,
        { part: boardId, pin: '2' },
        { part: boardId, pin: 'GND.1' },
      ),
    ).toBe(false);
    expect(
      areConnected(
        released,
        { part: 'btn1', pin: '1.l' },
        { part: 'btn1', pin: '2.l' },
      ),
    ).toBe(true);

    const pressed = buildNets({ ...input, pressedButtons: new Set(['btn1']) });
    expect(
      areConnected(
        pressed,
        { part: boardId, pin: '2' },
        { part: boardId, pin: 'GND.1' },
      ),
    ).toBe(true);
  });
});
