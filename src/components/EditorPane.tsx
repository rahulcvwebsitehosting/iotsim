import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { CompileDiagnostic } from '../compiler/diagnostics';
import {
  IOTSIM_DARK_THEME,
  loadMonaco,
  type IMarkerData,
  type IStandaloneCodeEditor,
  type MonacoApi,
} from '../monaco';
import type { SimStatus } from './layout';

interface EditorPaneProps {
  sketch: string;
  diagnostics: CompileDiagnostic[];
  compileMessage: string;
  status: SimStatus;
  onChange: (value: string) => void;
}

function toMarker(monaco: MonacoApi, diagnostic: CompileDiagnostic): IMarkerData {
  const severity =
    diagnostic.severity === 'error'
      ? monaco.MarkerSeverity.Error
      : diagnostic.severity === 'warning'
        ? monaco.MarkerSeverity.Warning
        : monaco.MarkerSeverity.Info;
  return {
    severity,
    message: diagnostic.message,
    startLineNumber: diagnostic.line,
    startColumn: diagnostic.column,
    endLineNumber: diagnostic.line,
    endColumn: diagnostic.column + 1,
  };
}

/**
 * Inline styles for the placeholder shown while the editor chunk downloads.
 * The editor host has no stylesheet hook for this state, so the colours mirror
 * the `iotsim-dark` theme instead of adding new CSS.
 */
const placeholderStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: '#211f1a',
  color: '#7f7461',
  fontFamily: 'var(--font-mono)',
  fontSize: '10px',
  letterSpacing: '0.08em',
  userSelect: 'none',
};

export function EditorPane({
  sketch,
  diagnostics,
  compileMessage,
  status,
  onChange,
}: EditorPaneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<MonacoApi | null>(null);
  const onChangeRef = useRef(onChange);
  const sketchRef = useRef(sketch);
  /** Last value handed to `onChange`; guards against pointless round-trips. */
  const lastReportedRef = useRef<string | null>(null);
  const [monacoApi, setMonacoApi] = useState<MonacoApi | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  onChangeRef.current = onChange;
  sketchRef.current = sketch;

  useEffect(() => {
    let cancelled = false;
    loadMonaco()
      .then((api) => {
        if (!cancelled) setMonacoApi(api);
      })
      .catch((error: unknown) => {
        console.error('Failed to load the code editor', error);
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!monacoApi) return;
    const host = hostRef.current;
    if (!host) return;
    const editor = monacoApi.editor.create(host, {
      value: sketchRef.current,
      language: 'cpp',
      theme: IOTSIM_DARK_THEME,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, monospace",
      lineHeight: 21,
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      padding: { top: 12, bottom: 12 },
      renderLineHighlight: 'all',
      tabSize: 2,
      wordWrap: 'off',
    });
    editorRef.current = editor;
    monacoRef.current = monacoApi;
    lastReportedRef.current = sketchRef.current;

    const subscription = editor.onDidChangeModelContent(() => {
      const value = editor.getValue();
      if (value === lastReportedRef.current) return;
      lastReportedRef.current = value;
      onChangeRef.current(value);
    });

    return () => {
      subscription.dispose();
      editor.dispose();
      editorRef.current = null;
      monacoRef.current = null;
    };
  }, [monacoApi]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (editor.getValue() === sketch) return;
    // Programmatic updates (examples, restored projects) are not user edits.
    lastReportedRef.current = sketch;
    editor.setValue(sketch);
  }, [sketch, monacoApi]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !monaco || !model) return;
    const markers = diagnostics
      .filter((diagnostic) => diagnostic.file === 'sketch.ino')
      .map((diagnostic) => toMarker(monaco, diagnostic));
    monaco.editor.setModelMarkers(model, 'iotsim', markers);
  }, [diagnostics, monacoApi]);

  const focusDiagnostic = (diagnostic: CompileDiagnostic) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.revealLineInCenter(diagnostic.line);
    editor.setPosition({ lineNumber: diagnostic.line, column: diagnostic.column });
    editor.focus();
  };

  const hasSourceDiagnostics = diagnostics.some(
    (diagnostic) => diagnostic.file === 'sketch.ino',
  );

  return (
    <section className="editor-pane">
      <div className="panel-heading editor-heading">
        <span className="file-tab">sketch.ino</span>
        <span className="editor-badge">C++</span>
        <span className="editor-note">compiled locally · no server</span>
      </div>
      <div
        className="editor-host"
        ref={hostRef}
        data-testid="editor-host"
        style={{ position: 'relative' }}
      >
        {!monacoApi && !loadFailed && (
          <div style={placeholderStyle} data-testid="editor-loading">
            Loading editor…
          </div>
        )}
        {loadFailed && (
          <div style={placeholderStyle} data-testid="editor-error">
            Editor failed to load.
          </div>
        )}
      </div>
      <div className="diagnostics" data-testid="diagnostics" data-status={status}>
        {diagnostics.length > 0 ? (
          <ul className="diagnostic-list">
            {diagnostics.slice(0, 8).map((diagnostic, index) => (
              <li key={`${diagnostic.file}:${diagnostic.line}:${index}`}>
                <button
                  type="button"
                  className={`diagnostic diagnostic-${diagnostic.severity}`}
                  data-testid="diagnostic"
                  onClick={() => focusDiagnostic(diagnostic)}
                >
                  <span className="diagnostic-location">
                    {diagnostic.file}:{diagnostic.line}:{diagnostic.column}
                  </span>
                  <span>{diagnostic.message}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : compileMessage ? (
          <div className="diagnostic-message" data-testid="compile-message">
            {compileMessage}
          </div>
        ) : (
          <div className="diagnostic-ok">
            {status === 'running'
              ? 'Firmware running · edit and press Run to rebuild'
              : 'No problems · press Run to compile and execute'}
          </div>
        )}
        {hasSourceDiagnostics && (
          <div className="diagnostic-footnote">Markers are shown in the editor gutter.</div>
        )}
      </div>
    </section>
  );
}
