import type { PartType } from '../model/types';

export interface SimConfig {
  boardId: string;
  parts: { id: string; type: PartType }[];
  wires: {
    from: { part: string; pin: string };
    to: { part: string; pin: string };
  }[];
}

export interface LedVisual {
  on: boolean;
  brightness: number;
}

export interface SimState {
  leds: Record<string, LedVisual>;
  d13: boolean;
}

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

export type SimCommand = SimInitMessage | SimButtonMessage;

export type SimEvent =
  | { type: 'state'; state: SimState }
  | { type: 'serial'; text: string }
  | { type: 'error'; message: string };
