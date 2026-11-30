import type { PartType } from './types';

export interface PartDefinition {
  type: PartType;
  tag: string;
  label: string;
  shortLabel: string;
  description: string;
  pins: readonly string[];
  defaultProperties: Record<string, string>;
}

export const PART_DEFS: Record<PartType, PartDefinition> = {
  'arduino-uno': {
    type: 'arduino-uno',
    tag: 'wokwi-arduino-uno',
    label: 'Arduino Uno',
    shortLabel: 'Uno',
    description: 'ATmega328P board. Runs real compiled AVR firmware.',
    pins: [
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13',
      'A0',
      'A1',
      'A2',
      'A3',
      'A4',
      'A5',
      'A4.2',
      'A5.2',
      'GND.1',
      'GND.2',
      'GND.3',
      '5V',
      '3.3V',
      'VIN',
      'AREF',
      'RESET',
      'IOREF',
    ],
    defaultProperties: {},
  },
  'wokwi-led': {
    type: 'wokwi-led',
    tag: 'wokwi-led',
    label: 'LED',
    shortLabel: 'LED',
    description: 'Standard 5 mm LED. Anode and cathode pins.',
    pins: ['A', 'C'],
    defaultProperties: { color: 'red' },
  },
  'wokwi-resistor': {
    type: 'wokwi-resistor',
    tag: 'wokwi-resistor',
    label: 'Resistor',
    shortLabel: 'Resistor',
    description: 'Current-limiting resistor. Value shown by the colour bands.',
    pins: ['1', '2'],
    defaultProperties: { value: '220' },
  },
  'wokwi-pushbutton': {
    type: 'wokwi-pushbutton',
    tag: 'wokwi-pushbutton',
    label: 'Pushbutton',
    shortLabel: 'Button',
    description: 'Momentary tactile switch. Wire one side to a pin, the other to GND.',
    pins: ['1.l', '2.l', '1.r', '2.r'],
    defaultProperties: { label: '' },
  },
};

export const PALETTE_ORDER: PartType[] = [
  'arduino-uno',
  'wokwi-led',
  'wokwi-resistor',
  'wokwi-pushbutton',
];

export const LED_COLORS = ['red', 'green', 'blue', 'yellow', 'white'] as const;

export const RESISTOR_VALUES = ['220', '330', '470', '1000', '2200', '10000'] as const;

export function getPartDef(type: PartType): PartDefinition {
  return PART_DEFS[type];
}

export function isPartType(value: string): value is PartType {
  return value in PART_DEFS;
}
