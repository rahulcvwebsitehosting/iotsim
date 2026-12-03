import type { CompileDiagnostic } from './diagnostics';
import { detectLibraries, unityIncludes } from './libraries';

export interface CompileSuccess {
  ok: true;
  hex: string;
  flashBytes: number;
  fitsTarget: boolean;
  durationMs: number;
}

export interface CompileFailure {
  ok: false;
  diagnostics: CompileDiagnostic[];
  message: string;
}

export type CompileResult = CompileSuccess | CompileFailure;

interface WorkerMessage {
  type: 'result';
  ok: boolean;
  hex?: string;
  flashBytes?: number;
  fitsTarget?: boolean;
  diagnostics?: CompileDiagnostic[];
  message?: string;
}

const COMPILE_TIMEOUT_MS = 180_000;

/**
 * The `.ino` prelude is required by the horang toolchain, which expects a full
 * C++ translation unit including Arduino.h. `#line` keeps diagnostics mapped
 * to the user's line numbers.
 *
 * Libraries that the sketch asks for are appended at the very end of the
 * translation unit. The compiler builds a single translation unit, so the
 * library sources have to be pulled in explicitly; appending them keeps the
 * user's own line numbers intact.
 */
export function wrapSketch(source: string): string {
  const unity = unityIncludes(detectLibraries(source));
  const suffix = unity ? `\n${unity}\n` : '\n';
  return `#include <Arduino.h>\n#line 1 "sketch.ino"\n${source}${suffix}`;
}

export function compilerAssetsBase(): string {
  return new URL('/avr/', window.location.origin).href;
}

export function compileSketch(source: string): Promise<CompileResult> {
  const startedAt = performance.now();
  return new Promise<CompileResult>((resolve) => {
    const worker = new Worker(new URL('./compiler.worker.ts', import.meta.url), {
      type: 'module',
      name: 'iotsim-compiler',
    });
    let settled = false;

    const finish = (result: Omit<CompileSuccess, 'durationMs'> | CompileFailure): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      worker.terminate();
      if (result.ok) {
        resolve({ ...result, durationMs: Math.round(performance.now() - startedAt) });
      } else {
        resolve(result);
      }
    };

    const timeout = window.setTimeout(() => {
      finish({
        ok: false,
        diagnostics: [],
        message: `Compilation timed out after ${Math.round(COMPILE_TIMEOUT_MS / 1000)} seconds. Try a smaller sketch or reload the page.`,
      });
    }, COMPILE_TIMEOUT_MS);

    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const data = event.data;
      if (data.type !== 'result') return;
      if (data.ok && data.hex) {
        finish({
          ok: true,
          hex: data.hex,
          flashBytes: data.flashBytes ?? 0,
          fitsTarget: data.fitsTarget ?? true,
        });
        return;
      }
      finish({
        ok: false,
        diagnostics: data.diagnostics ?? [],
        message: data.message || 'Compilation failed for an unknown reason.',
      });
    };

    worker.onerror = (event) => {
      finish({
        ok: false,
        diagnostics: [],
        message: event.message || 'The compiler worker crashed. Reload and try again.',
      });
    };

    worker.postMessage({
      source: wrapSketch(source),
      assetsBase: compilerAssetsBase(),
    });
  });
}
