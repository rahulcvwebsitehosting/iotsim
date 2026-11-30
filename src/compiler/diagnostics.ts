export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface CompileDiagnostic {
  file: string;
  line: number;
  column: number;
  severity: DiagnosticSeverity;
  message: string;
}

const DIAGNOSTIC_RE = /^(.*?):(\d+):(\d+):\s*(fatal error|error|warning|note):\s*(.*)$/;

function stripToolPrefix(line: string): string {
  return line.replace(/^\[[a-z0-9+_.-]+\]\s*/i, '').trim();
}

function severityOf(kind: string): DiagnosticSeverity {
  if (kind === 'warning') return 'warning';
  if (kind === 'note') return 'info';
  return 'error';
}

function basename(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  return normalized.slice(normalized.lastIndexOf('/') + 1);
}

export function parseCompilerError(rawMessage: string): CompileDiagnostic[] {
  const diagnostics: CompileDiagnostic[] = [];
  const seen = new Set<string>();
  const lines = rawMessage.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = stripToolPrefix(rawLine);
    if (!line) continue;
    const match = DIAGNOSTIC_RE.exec(line);
    if (!match) continue;
    const [, file, lineNumber, columnNumber, kind, message] = match;
    const diagnostic: CompileDiagnostic = {
      file: basename(file),
      line: Number(lineNumber),
      column: Number(columnNumber),
      severity: severityOf(kind),
      message: message.trim(),
    };
    const key = `${diagnostic.file}:${diagnostic.line}:${diagnostic.column}:${diagnostic.severity}:${diagnostic.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    diagnostics.push(diagnostic);
  }

  return diagnostics;
}

export function cleanCompilerMessage(rawMessage: string): string {
  const lines = rawMessage
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split(/\r?\n/)
    .map((line) => stripToolPrefix(line))
    .filter((line) => line.length > 0);

  const useful = lines.filter(
    (line) =>
      !line.startsWith('avr-ld did not produce') &&
      !line.includes('undefined reference to `setup') &&
      !line.includes('undefined reference to `loop'),
  );

  const text = (useful.length ? useful : lines).join('\n').trim();
  return text.length > 4000 ? `${text.slice(0, 4000)}\n…` : text;
}
