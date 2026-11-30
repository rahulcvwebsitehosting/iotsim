import { useEffect, useRef } from 'react';
import type { CompileDiagnostic } from '../compiler/diagnostics';
import { monaco } from '../monaco';
import type { SimStatus } from './Toolbar';

interface EditorPaneProps {
  sketch: string;
  diagnostics: CompileDiagnostic[];
  compileMessage: string;
  status: SimStatus;
  onChange: (value: string) => void;
}

function toMarker(diagnostic: CompileDiagnostic): monaco.editor.IMarkerData {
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

export function EditorPane({
  sketch,
  diagnostics,
  compileMessage,
  status,
  onChange,
}: EditorPaneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const editor = monaco.editor.create(host, {
      value: sketch,
      language: 'cpp',
      theme: 'iotsim-dark',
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
    const subscription = editor.onDidChangeModelContent(() => {
      onChangeRef.current(editor.getValue());
    });
    return () => {
      subscription.dispose();
      editor.dispose();
      editorRef.current = null;
    };
    // The editor is created once; subsequent sketch changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (editor && editor.getValue() !== sketch) editor.setValue(sketch);
  }, [sketch]);

  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    const markers = diagnostics
      .filter((diagnostic) => diagnostic.file === 'sketch.ino')
      .map(toMarker);
    monaco.editor.setModelMarkers(model, 'iotsim', markers);
  }, [diagnostics]);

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
      <div className="editor-host" ref={hostRef} data-testid="editor-host" />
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
