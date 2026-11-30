import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import 'monaco-editor/languages/definitions/cpp/register.js';

interface MonacoGlobal {
  MonacoEnvironment?: {
    getWorker: () => Worker;
  };
}

(self as unknown as MonacoGlobal).MonacoEnvironment = {
  getWorker: () => new editorWorker(),
};

monaco.editor.defineTheme('iotsim-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '64748b' },
    { token: 'keyword', foreground: '7dd3fc' },
    { token: 'string', foreground: '86efac' },
    { token: 'number', foreground: 'fbbf24' },
  ],
  colors: {
    'editor.background': '#0b1220',
    'editor.foreground': '#e2e8f0',
    'editorLineNumber.foreground': '#475569',
    'editorLineNumber.activeForeground': '#94a3b8',
    'editor.lineHighlightBackground': '#111c2e',
    'editor.selectionBackground': '#1d4ed866',
    'editorCursor.foreground': '#22c55e',
    'editorIndentGuide.background1': '#1e293b',
  },
});

export { monaco };
