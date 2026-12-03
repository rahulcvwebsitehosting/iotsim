import type * as Monaco from 'monaco-editor/editor/editor.api';
import { IOTSIM_DARK_THEME, iotsimDarkThemeData } from './theme';

/**
 * Runtime shape of the Monaco API that is loaded on demand.
 *
 * Only the API-only entry point (`monaco-editor/editor/editor.api`) is used, so
 * none of the bundled language services (TypeScript/JSON/CSS/HTML workers) are
 * pulled in. The C++ tokenizer is registered separately as a side effect.
 */
export type MonacoApi = typeof Monaco;

/** Marker payload accepted by `monaco.editor.setModelMarkers`. */
export type IMarkerData = Monaco.editor.IMarkerData;

/** Marker severity enum (`Error`, `Warning`, `Info`). */
export type MarkerSeverity = Monaco.MarkerSeverity;

/** The standalone code editor instance created by `monaco.editor.create`. */
export type IStandaloneCodeEditor = Monaco.editor.IStandaloneCodeEditor;

let monacoPromise: Promise<MonacoApi> | null = null;

async function importMonaco(): Promise<MonacoApi> {
  const [monaco] = await Promise.all([
    import('monaco-editor/editor/editor.api'),
    // Basic-language Monarch tokenizer for C/C++ (syntax highlighting only).
    import('monaco-editor/languages/definitions/cpp/register.js'),
  ]);
  monaco.editor.defineTheme(IOTSIM_DARK_THEME, iotsimDarkThemeData);
  return monaco;
}

/**
 * Loads Monaco once and resolves with the API.
 *
 * The editor bundle is split into its own chunk and is only fetched when the
 * code editor is actually mounted. Repeated calls share the same promise; a
 * failed load is not cached so a later mount can retry.
 */
export function loadMonaco(): Promise<MonacoApi> {
  if (!monacoPromise) {
    monacoPromise = importMonaco().catch((error: unknown) => {
      monacoPromise = null;
      throw error;
    });
  }
  return monacoPromise;
}

export { IOTSIM_DARK_THEME, iotsimDarkThemeData };
