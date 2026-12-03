import type * as Monaco from 'monaco-editor/editor/editor.api';

/**
 * Name of the Monaco theme used by the code editor.
 */
export const IOTSIM_DARK_THEME = 'iotsim-dark';

/**
 * `iotsim-dark` theme definition.
 *
 * The rules and colours are kept byte-for-byte identical to the theme that was
 * previously registered from `src/monaco.ts` so the editor keeps rendering the
 * exact same pixels.
 */
export const iotsimDarkThemeData: Monaco.editor.IStandaloneThemeData = {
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
};
