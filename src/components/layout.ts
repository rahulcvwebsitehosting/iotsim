export const PART_HEADER_HEIGHT = 24;
export const CANVAS_WIDTH = 1400;
export const CANVAS_HEIGHT = 900;
export const GRID_SIZE = 20;

export type SimStatus = 'idle' | 'compiling' | 'running' | 'stopped' | 'error';

/** Which screen the shell is showing. The bench is the simulator itself. */
export type AppView = 'bench' | 'parts' | 'samples';
