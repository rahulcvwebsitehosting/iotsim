import { EXAMPLES } from '../model/examples';
import type { AppView, SimStatus } from './layout';

interface ToolbarProps {
  view: AppView;
  name: string;
  status: SimStatus;
  flash: { bytes: number; fits: boolean } | null;
  d13: boolean;
  canReset: boolean;
  compileSeconds?: number;
  onView: (view: AppView) => void;
  onNameChange: (name: string) => void;
  onRun: () => void;
  onStop: () => void;
  onReset: () => void;
  onExample: (id: string) => void;
  onExport: () => void;
  onImport: () => void;
}

const VIEWS: readonly { id: AppView; label: string; testid: string }[] = [
  { id: 'bench', label: 'Bench', testid: 'nav-bench' },
  { id: 'parts', label: 'All parts', testid: 'nav-parts' },
  { id: 'samples', label: 'Samples', testid: 'nav-samples' },
];

const STATUS_LABEL: Record<SimStatus, string> = {
  idle: 'Ready',
  compiling: 'Compiling',
  running: 'Running',
  stopped: 'Stopped',
  error: 'Error',
};

function IconPlay() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
      <path d="M4.6 2.6 13 8l-8.4 5.4z" fill="currentColor" />
    </svg>
  );
}

function IconStop() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <rect x="3.4" y="3.4" width="9.2" height="9.2" rx="1.2" fill="currentColor" />
    </svg>
  );
}

function IconReset() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
      <path
        d="M13 8a5 5 0 1 1-1.6-3.7M13 2.4V6H9.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Toolbar({
  view,
  name,
  status,
  flash,
  d13,
  canReset,
  compileSeconds = 0,
  onView,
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
        <span className="brand-lamp" aria-hidden="true">
          <i className="brand-lamp-leg leg-left" />
          <i className="brand-lamp-leg leg-right" />
          <i className="brand-lamp-lens" />
        </span>
        <span className="brand-copy">
          <strong>IOTSim</strong>
          <span>small machines, real code</span>
        </span>
      </div>

      <div className="toolbar-nav" role="tablist" aria-label="Screens">
        {VIEWS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={view === entry.id}
            data-testid={entry.testid}
            className={view === entry.id ? 'seg-button active' : 'seg-button'}
            onClick={() => onView(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {view === 'bench' && (
        <>
          <div className="project-block">
            <label htmlFor="project-name">Project</label>
            <input
              id="project-name"
              className="project-name"
              value={name}
              maxLength={80}
              aria-label="Project name"
              onChange={(event) => onNameChange(event.target.value)}
            />
          </div>

          <div className="toolbar-actions">
            <button
              type="button"
              className="button button-run"
              data-testid="run-button"
              onClick={onRun}
              disabled={status === 'compiling'}
              title="Compile and run (Ctrl+Enter)"
            >
              <IconPlay />
              {status === 'compiling' ? 'Building' : 'Run'}
            </button>
            <button
              type="button"
              className="button"
              data-testid="stop-button"
              onClick={onStop}
              disabled={status !== 'running' && status !== 'compiling'}
              title={
                status === 'compiling'
                  ? 'Cancel the build'
                  : 'Stop the simulation'
              }
            >
              <IconStop />
              Stop
            </button>
            <button
              type="button"
              className="button button-quiet"
              data-testid="reset-button"
              onClick={onReset}
              disabled={!canReset}
              title="Restart the last build"
            >
              <IconReset />
              Reset
            </button>
          </div>

          <div
            className={`status-pill status-${status}`}
            data-testid="sim-status"
            data-status={status}
            role="status"
          >
            <span className="status-dot" />
            <span className="status-label">{STATUS_LABEL[status]}</span>
            {status === 'compiling' && (
              <span className="status-seconds" data-testid="compile-seconds">
                {compileSeconds}s
              </span>
            )}
            {status === 'compiling' && <span className="status-sweep" aria-hidden="true" />}
          </div>

          <div className="toolbar-meta">
            <span className="d13" data-testid="d13" data-on={d13 ? 'true' : 'false'}>
              <span className="d13-dot" />
              <span>D13</span>
            </span>
            <span className="flash" data-testid="flash-usage">
              <span className="flash-label">flash</span>
              {flash ? `${flash.bytes.toLocaleString()} / 32,256 B` : 'not built'}
            </span>
          </div>
        </>
      )}

      <div className="toolbar-menu">
        {view === 'bench' && (
          <>
            <select
              className="example-select"
              aria-label="Load example"
              value=""
              data-testid="example-select"
              onChange={(event) => {
                if (event.target.value) onExample(event.target.value);
              }}
            >
              <option value="">Starter circuits</option>
              {EXAMPLES.map((example) => (
                <option key={example.id} value={example.id}>
                  {example.name}
                </option>
              ))}
            </select>
            <button type="button" className="button button-quiet" onClick={onImport}>
              Import
            </button>
            <button type="button" className="button button-quiet" onClick={onExport}>
              Export
            </button>
          </>
        )}
        <a
          className="button button-quiet button-icon"
          href="https://github.com/rahulcvwebsitehosting/iotsim"
          target="_blank"
          rel="noreferrer"
          aria-label="Open the IOTSim GitHub repository"
          title="GitHub"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              fill="currentColor"
              d="M8 1.3a6.7 6.7 0 0 0-2.1 13c.3.1.5-.1.5-.3v-1.2c-1.9.4-2.3-.8-2.3-.8-.3-.8-.8-1-.8-1-.6-.4 0-.4 0-.4.7 0 1.1.7 1.1.7.6 1.1 1.6.8 2 .6.1-.5.3-.8.5-1-1.5-.2-3.1-.8-3.1-3.4 0-.8.3-1.4.7-1.9-.1-.2-.3-.9.1-1.9 0 0 .6-.2 1.9.7a6.4 6.4 0 0 1 3.4 0c1.3-.9 1.9-.7 1.9-.7.4 1 .2 1.7.1 1.9.4.5.7 1.1.7 1.9 0 2.6-1.6 3.2-3.1 3.4.3.2.5.7.5 1.4v2.1c0 .2.2.4.5.3A6.7 6.7 0 0 0 8 1.3z"
            />
          </svg>
        </a>
      </div>
    </header>
  );
}
