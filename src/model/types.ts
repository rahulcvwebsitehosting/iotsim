export type PartType =
  | 'arduino-uno'
  | 'wokwi-led'
  | 'wokwi-resistor'
  | 'wokwi-pushbutton';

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

export interface PartInstance {
  id: string;
  type: PartType;
  x: number;
  y: number;
  rotation: Rotation;
  properties: Record<string, string | number | boolean>;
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
export const MAX_PARTS = 200;
export const MAX_WIRES = 500;
