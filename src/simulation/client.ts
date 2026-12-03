import type { PropertyValue } from '../model/types';
import type { SimConfig, SimEvent, SimState } from './messages';

export interface SimulationHandlers {
  onState: (state: SimState) => void;
  onSerial: (text: string) => void;
  onError: (message: string) => void;
}

export class SimulationClient {
  private worker: Worker | null = null;
  private readonly handlers: SimulationHandlers;

  constructor(handlers: SimulationHandlers) {
    this.handlers = handlers;
  }

  start(hex: string, config: SimConfig): void {
    this.stop();
    const worker = new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
      name: 'iotsim-simulation',
    });
    this.worker = worker;

    worker.onmessage = (event: MessageEvent<SimEvent>) => {
      const message = event.data;
      if (message.type === 'state') this.handlers.onState(message.state);
      else if (message.type === 'serial') this.handlers.onSerial(message.text);
      else if (message.type === 'error') this.handlers.onError(message.message);
    };

    worker.onerror = (event) => {
      this.handlers.onError(event.message || 'Simulation worker crashed');
    };

    worker.postMessage({ type: 'init', hex, config });
  }

  setButton(partId: string, pressed: boolean): void {
    this.worker?.postMessage({ type: 'button', partId, pressed });
  }

  updatePart(partId: string, properties: Record<string, PropertyValue>): void {
    this.worker?.postMessage({ type: 'part', partId, properties });
  }

  setKeypad(partId: string, row: number, column: number, pressed: boolean): void {
    this.worker?.postMessage({ type: 'keypad', partId, row, column, pressed });
  }

  setJoystick(partId: string, pressed: boolean): void {
    this.worker?.postMessage({ type: 'joystick', partId, pressed });
  }

  stop(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
