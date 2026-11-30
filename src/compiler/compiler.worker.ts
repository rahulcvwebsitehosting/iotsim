/// <reference lib="webworker" />

import { buildFirmware, SENSOR } from '@horang-corp/avr-gcc-wasm/firmware-builder';
import { cleanCompilerMessage, parseCompilerError } from './diagnostics';

interface CompileRequest {
  source: string;
  assetsBase: string;
}

type WorkerScope = {
  postMessage: (message: unknown) => void;
  onmessage: ((event: MessageEvent<CompileRequest>) => void) | null;
};

const scope = self as unknown as WorkerScope;

scope.onmessage = async (event) => {
  const { source, assetsBase } = event.data;
  try {
    const result = await buildFirmware({
      source,
      sensors: [SENSOR.OLED, SENSOR.TOF],
      assetsBase,
    });
    scope.postMessage({
      type: 'result',
      ok: true,
      hex: result.hex,
      flashBytes: result.flashBytes,
      fitsTarget: result.fitsTarget,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    scope.postMessage({
      type: 'result',
      ok: false,
      diagnostics: parseCompilerError(message),
      message: cleanCompilerMessage(message),
    });
  }
};
