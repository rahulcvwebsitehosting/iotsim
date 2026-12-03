import { describe, expect, it } from 'vitest';
import { areConnected, buildNets, getNet, getPull } from './nets';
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

describe('resistor semantics', () => {
  it('does not short a pull-up resistor to the 5 V rail', () => {
    const nets = buildNets({
      boardId,
      parts: [
        { id: 'r1', type: 'wokwi-resistor' as PartType, properties: { value: '10000' } },
      ],
      wires: [
        { from: { part: boardId, pin: '5V' }, to: { part: 'r1', pin: '1' } },
        { from: { part: 'r1', pin: '2' }, to: { part: boardId, pin: '2' } },
      ],
    });

    expect(
      areConnected(nets, { part: boardId, pin: '5V' }, { part: boardId, pin: '2' }),
    ).toBe(false);
    expect(getPull(nets, boardId, '2')).toMatchObject({ up: true, upOhms: 10000 });
  });

  it('does not short a pull-down resistor to ground', () => {
    const nets = buildNets({
      boardId,
      parts: [
        { id: 'r1', type: 'wokwi-resistor' as PartType, properties: { value: '10000' } },
      ],
      wires: [
        { from: { part: boardId, pin: '2' }, to: { part: 'r1', pin: '1' } },
        { from: { part: 'r1', pin: '2' }, to: { part: boardId, pin: 'GND.1' } },
      ],
    });

    expect(
      areConnected(nets, { part: boardId, pin: '2' }, { part: boardId, pin: 'GND.1' }),
    ).toBe(false);
    expect(getPull(nets, boardId, '2')).toMatchObject({ down: true, downOhms: 10000 });
  });

  it('keeps a button + pull-up on a separate net from the 5 V rail', () => {
    const nets = buildNets({
      boardId,
      parts: [
        { id: 'r1', type: 'wokwi-resistor' as PartType },
        { id: 'btn1', type: 'wokwi-pushbutton' as PartType },
      ],
      wires: [
        { from: { part: boardId, pin: '5V' }, to: { part: 'r1', pin: '1' } },
        { from: { part: 'r1', pin: '2' }, to: { part: boardId, pin: '2' } },
        { from: { part: boardId, pin: '2' }, to: { part: 'btn1', pin: '1.l' } },
        { from: { part: 'btn1', pin: '2.r' }, to: { part: boardId, pin: 'GND.1' } },
      ],
    });

    expect(
      areConnected(nets, { part: boardId, pin: '5V' }, { part: boardId, pin: '2' }),
    ).toBe(false);
    expect(
      areConnected(nets, { part: boardId, pin: '2' }, { part: boardId, pin: 'GND.1' }),
    ).toBe(false);
  });

  it('reports a potential divider when two resistors straddle a signal', () => {
    const nets = buildNets({
      boardId,
      parts: [
        { id: 'r1', type: 'wokwi-resistor' as PartType, properties: { value: '10000' } },
        { id: 'r2', type: 'wokwi-resistor' as PartType, properties: { value: '10000' } },
      ],
      wires: [
        { from: { part: boardId, pin: '5V' }, to: { part: 'r1', pin: '1' } },
        { from: { part: 'r1', pin: '2' }, to: { part: boardId, pin: 'A0' } },
        { from: { part: 'A0' === 'A0' ? boardId : boardId, pin: 'A0' }, to: { part: 'r2', pin: '1' } },
        { from: { part: 'r2', pin: '2' }, to: { part: boardId, pin: 'GND.1' } },
      ],
    });

    expect(getPull(nets, boardId, 'A0')).toMatchObject({ up: true, down: true });
  });

  it('keeps a series resistor as a conducting link', () => {
    const nets = buildNets({
      boardId,
      parts: [{ id: 'r1', type: 'wokwi-resistor' as PartType }],
      wires: [
        { from: { part: boardId, pin: '13' }, to: { part: 'r1', pin: '1' } },
        { from: { part: 'r1', pin: '2' }, to: { part: boardId, pin: '12' } },
      ],
    });

    expect(
      areConnected(nets, { part: boardId, pin: '13' }, { part: boardId, pin: '12' }),
    ).toBe(true);
    expect(getPull(nets, boardId, '13')).toBeUndefined();
  });
});

describe('stateful parts', () => {
  it('closes the joystick select switch onto its own ground pin', () => {
    const input = {
      boardId,
      parts: [{ id: 'joy1', type: 'wokwi-analog-joystick' as PartType }],
      wires: [
        { from: { part: 'joy1', pin: 'GND' }, to: { part: boardId, pin: 'GND.1' } },
        { from: { part: 'joy1', pin: 'SEL' }, to: { part: boardId, pin: '3' } },
      ],
    };

    const released = buildNets(input);
    expect(
      areConnected(released, { part: 'joy1', pin: 'SEL' }, { part: 'joy1', pin: 'GND' }),
    ).toBe(false);

    const pressed = buildNets({ ...input, joystickButtons: new Set(['joy1']) });
    expect(
      areConnected(pressed, { part: 'joy1', pin: 'SEL' }, { part: 'joy1', pin: 'GND' }),
    ).toBe(true);
    expect(
      areConnected(pressed, { part: boardId, pin: '3' }, { part: boardId, pin: 'GND.1' }),
    ).toBe(true);
  });

  it('switches the relay contacts with the coil', () => {
    const input = {
      boardId,
      parts: [{ id: 'relay1', type: 'wokwi-ks2e-m-dc5' as PartType }],
      wires: [
        { from: { part: 'relay1', pin: 'P1' }, to: { part: boardId, pin: '7' } },
        { from: { part: 'relay1', pin: 'NO1' }, to: { part: boardId, pin: '8' } },
        { from: { part: 'relay1', pin: 'NC1' }, to: { part: boardId, pin: '9' } },
      ],
    };

    const idle = buildNets(input);
    expect(
      areConnected(idle, { part: 'relay1', pin: 'P1' }, { part: 'relay1', pin: 'NC1' }),
    ).toBe(true);
    expect(
      areConnected(idle, { part: 'relay1', pin: 'P1' }, { part: 'relay1', pin: 'NO1' }),
    ).toBe(false);

    const energized = buildNets({ ...input, energizedRelays: new Set(['relay1']) });
    expect(
      areConnected(energized, { part: 'relay1', pin: 'P1' }, { part: 'relay1', pin: 'NO1' }),
    ).toBe(true);
    expect(
      areConnected(energized, { part: 'relay1', pin: 'P1' }, { part: 'relay1', pin: 'NC1' }),
    ).toBe(false);
  });
});
