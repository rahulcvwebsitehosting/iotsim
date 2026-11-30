export type SimStatus = 'idle' | 'compiling' | 'running' | 'stopped' | 'error';

interface ToolbarProps {
  name: string;
  status: SimStatus;
  flash: { bytes: number; fits: boolean } | null;
  d13: boolean;
  canReset: boolean;
  onNameChange: (name: string) => void;
  onRun: () => void;
  onStop: () => void;
  onReset: () => void;
  onExample: (id: string) => void;
  onExport: () => void;
  onImport: () => void;
}

const STATUS_LABEL: Record<SimStatus, string> = {
  idle: 'Ready',
  compiling: 'Compiling',
  running: 'Running',
  stopped: 'Stopped',
  error: 'Error',
};

export function Toolbar({
  name,
  status,
  flash,
  d13,
  canReset,
  onNameChange,
  onRun,
  onStop,
  onReset,
  onExample,
  onExport,
  onImport,
}: ToolbarProps) {
  return (
    <header className="toolbar">
      <div className="brand">
        <span className="brand-mark">P</span>
        <span className="brand-copy">
          <strong>IOTSim</strong>
          <span>Browser AVR simulator</span>
        </span>
      </div>

      <input
        className="project-name"
        value={name}
        maxLength={80}
        aria-label="Project name"
        onChange={(event) => onNameChange(event.target.value)}
      />

      <div className="toolbar-actions">
        <button
          type="button"
          className="button button-run"
          data-testid="run-button"
          onClick={onRun}
          disabled={status === 'compiling'}
        >
          <span aria-hidden="true">▶</span> Run
        </button>
        <button
          type="button"
          className="button"
          data-testid="stop-button"
          onClick={onStop}
          disabled={status !== 'running'}
        >
          <span aria-hidden="true">■</span> Stop
        </button>
        <button
          type="button"
          className="button"
          data-testid="reset-button"
          onClick={onReset}
          disabled={!canReset}
        >
          <span aria-hidden="true">↺</span> Reset
        </button>
      </div>

      <div
        className={`status-pill status-${status}`}
        data-testid="sim-status"
        data-status={status}
      >
        <span className="status-dot" />
        {STATUS_LABEL[status]}
      </div>

      <div className="toolbar-meta">
        <span className="d13" data-testid="d13" data-on={d13 ? 'true' : 'false'}>
          <span className="d13-dot" /> D13
        </span>
        <span className="flash" data-testid="flash-usage">
          {flash
            ? `${flash.bytes.toLocaleString()} / 32,256 B`
            : 'Flash —'}
        </span>
      </div>

      <div className="toolbar-menu">
        <select
          className="example-select"
          aria-label="Load example"
          value=""
          data-testid="example-select"
          onChange={(event) => {
            if (event.target.value) onExample(event.target.value);
          }}
        >
          <option value="">Examples…</option>
          <option value="blink">Blink</option>
          <option value="button">Button + LED</option>
        </select>
        <button type="button" className="button button-ghost" onClick={onImport}>
          Import
        </button>
        <button type="button" className="button button-ghost" onClick={onExport}>
          Export
        </button>
        <a
          className="button button-ghost"
          href="https://github.com/rahulcvwebsitehosting/iotsim"
          target="_blank"
          rel="noreferrer"
        >
          GitHub
        </a>
      </div>
    </header>
  );
}
