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
    { token: 'comment', foreground: '8b7f6c', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'e6a56b' },
    { token: 'string', foreground: 'a9c58f' },
    { token: 'number', foreground: 'e0b45c' },
    { token: 'type', foreground: 'd9c7a2' },
    { token: 'identifier', foreground: 'ece4d4' },
  ],
  colors: {
    'editor.background': '#211f1a',
    'editor.foreground': '#ece4d4',
    'editorLineNumber.foreground': '#5e5649',
    'editorLineNumber.activeForeground': '#b8a98f',
    'editor.lineHighlightBackground': '#2b2821',
    'editor.selectionBackground': '#c7472f55',
    'editorCursor.foreground': '#ff6b4a',
    'editorIndentGuide.background1': '#373228',
    'editorWidget.background': '#29251f',
    'editorWidget.border': '#4a4336',
  },
});

export { monaco };
