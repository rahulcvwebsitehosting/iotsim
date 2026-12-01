export type PartType = string;

export type Rotation = 0 | 90 | 180 | 270;

export interface PartEndpoint {
  part: string;
  pin: string;
}

export interface Wire {
  id: string;
  from: PartEndpoint;
  to: PartEndpoint;
  color: string;
}

export type PropertyValue = string | number | boolean;

export interface PartInstance {
  id: string;
  type: PartType;
  x: number;
  y: number;
  rotation: Rotation;
  properties: Record<string, PropertyValue>;
}

export interface BoardInstance {
  id: string;
  type: 'arduino-uno';
  x: number;
  y: number;
  rotation: Rotation;
}

export interface Project {
  schemaVersion: 1;
  name: string;
  board: BoardInstance;
  parts: PartInstance[];
  wires: Wire[];
  sketch: string;
}

export interface PinInfo {
  name: string;
  x: number;
  y: number;
}

export const PROJECT_SCHEMA_VERSION = 1 as const;

export const STORAGE_KEY = 'iotsim.project.v1';
export const STORAGE_BACKUP_KEY = 'iotsim.project.v1.backup';
export const MAX_PROJECT_BYTES = 2 * 1024 * 1024;
export const MAX_SKETCH_BYTES = 256 * 1024;
export const MAX_PARTS = 250;
export const MAX_WIRES = 600;

export type AvrPortName = 'B' | 'C' | 'D';

export interface GpioMapping {
  port: AvrPortName;
  bit: number;
  label: string;
}

/**
 * Arduino Uno digital/analog pin mapping for the ATmega328P.
 * Analog pins can also be used as digital pins 14-19.
 */
export const UNO_GPIO: Record<string, GpioMapping> = {
  '0': { port: 'D', bit: 0, label: 'D0 / RX' },
  '1': { port: 'D', bit: 1, label: 'D1 / TX' },
  '2': { port: 'D', bit: 2, label: 'D2' },
  '3': { port: 'D', bit: 3, label: 'D3 / PWM' },
  '4': { port: 'D', bit: 4, label: 'D4' },
  '5': { port: 'D', bit: 5, label: 'D5 / PWM' },
  '6': { port: 'D', bit: 6, label: 'D6 / PWM' },
  '7': { port: 'D', bit: 7, label: 'D7' },
  '8': { port: 'B', bit: 0, label: 'D8' },
  '9': { port: 'B', bit: 1, label: 'D9 / PWM' },
  '10': { port: 'B', bit: 2, label: 'D10 / PWM / SS' },
  '11': { port: 'B', bit: 3, label: 'D11 / PWM / MOSI' },
  '12': { port: 'B', bit: 4, label: 'D12 / MISO' },
  '13': { port: 'B', bit: 5, label: 'D13 / SCK' },
  A0: { port: 'C', bit: 0, label: 'A0' },
  A1: { port: 'C', bit: 1, label: 'A1' },
  A2: { port: 'C', bit: 2, label: 'A2' },
  A3: { port: 'C', bit: 3, label: 'A3' },
  A4: { port: 'C', bit: 4, label: 'A4 / SDA' },
  A5: { port: 'C', bit: 5, label: 'A5 / SCL' },
};

export const UNO_GROUND_PINS = new Set(['GND.1', 'GND.2', 'GND.3']);
export const UNO_POWER_PINS = new Set(['5V', '3.3V']);

export function isGroundPin(pin: string): boolean {
  return UNO_GROUND_PINS.has(pin);
}

export function isPowerPin(pin: string): boolean {
  return UNO_POWER_PINS.has(pin);
}
