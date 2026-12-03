import type { PartType, PropertyValue } from '../model/types';

export interface SimConfig {
  boardId: string;
  parts: {
    id: string;
    type: PartType;
    properties: Record<string, PropertyValue>;
  }[];
  wires: {
    from: { part: string; pin: string };
    to: { part: string; pin: string };
  }[];
}

export interface LedVisual {
  on: boolean;
  brightness: number;
}

export interface RgbVisual {
  r: number;
  g: number;
  b: number;
}

export interface LcdVisual {
  text: string;
  cursorX: number;
  cursorY: number;
  backlight: boolean;
  /** The cursor underline is shown. */
  cursorVisible: boolean;
  /** The cursor blinks. */
  blinkVisible: boolean;
  /** Raw character codes of the visible window, row by row. */
  characters: number[];
  /** Custom glyphs (CGRAM 0-7), eight rows of five pixels each. */
  glyphs: number[][];
}

export interface PixelVisual {
  r: number;
  g: number;
  b: number;
}

export interface SensorVisual {
  active: boolean;
  value: number;
}

export interface SimState {
  leds: Record<string, LedVisual>;
  rgb: Record<string, RgbVisual>;
  bars: Record<string, number[]>;
  sevenSeg: Record<string, number[]>;
  buzzers: Record<string, { active: boolean; frequency: number }>;
  servos: Record<string, { angle: number }>;
  relays: Record<string, boolean>;
  motors: Record<string, boolean>;
  lcds: Record<string, LcdVisual>;
  neopixels: Record<string, PixelVisual[]>;
  sensors: Record<string, SensorVisual>;
  d13: boolean;
  adc: number[];
}

export const EMPTY_SIM_STATE: SimState = {
  leds: {},
  rgb: {},
  bars: {},
  sevenSeg: {},
  buzzers: {},
  servos: {},
  relays: {},
  motors: {},
  lcds: {},
  neopixels: {},
  sensors: {},
  d13: false,
  adc: [0, 0, 0, 0, 0, 0],
};

export interface SimInitMessage {
  type: 'init';
  hex: string;
  config: SimConfig;
}

export interface SimButtonMessage {
  type: 'button';
  partId: string;
  pressed: boolean;
}

export interface SimPartMessage {
  type: 'part';
  partId: string;
  properties: Record<string, PropertyValue>;
}

export interface SimKeypadMessage {
  type: 'keypad';
  partId: string;
  row: number;
  column: number;
  pressed: boolean;
}

export interface SimJoystickMessage {
  type: 'joystick';
  partId: string;
  pressed: boolean;
}

export type SimCommand =
  | SimInitMessage
  | SimButtonMessage
  | SimPartMessage
  | SimKeypadMessage
  | SimJoystickMessage;

export type SimEvent =
  | { type: 'state'; state: SimState }
  | { type: 'serial'; text: string }
  | { type: 'error'; message: string };
