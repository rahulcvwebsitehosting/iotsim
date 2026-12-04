import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CompileDiagnostic } from './compiler/diagnostics';
import { compileSketch } from './compiler/compilerClient';
import {
  clearStoredBackup,
  createPart,
  hasStoredBackup,
  loadStoredBackup,
  loadStoredProject,
  newId,
  parseProjectJson,
  saveStoredProject,
} from './model/project';
import {
  MAX_PROJECT_BYTES,
  type PartType,
  type Project,
  type PropertyValue,
} from './model/types';
import { EXAMPLES, blinkExample } from './model/examples';
import type { Sample } from './model/samples';
import type { Selection } from './model/selection';
import { isGroundPin } from './board/uno';
import { PART_DEFS } from './model/parts';
import { wiringIssues } from './model/wiring';
import { toSimConfig } from './simulation/config';
import { SimulationClient } from './simulation/client';
import { EMPTY_SIM_STATE, type SimConfig, type SimState } from './simulation/messages';
import { Palette } from './components/Palette';
import { Canvas } from './components/Canvas';
import { Inspector } from './components/Inspector';
import { SerialMonitor } from './components/SerialMonitor';
import { Toolbar } from './components/Toolbar';
import { PartsGallery } from './components/PartsGallery';
import { SamplesGallery } from './components/SamplesGallery';
import type { AppView, SimStatus } from './components/layout';
import { EditorPane } from './components/EditorPane';

interface InitialProject {
  project: Project;
  notice: string | null;
  backupAvailable: boolean;
}

/** Open spots beside the board, so a click-to-add lands in the visible bench area. */
const ADD_SPOTS = [
  { x: 340, y: 100 },
  { x: 490, y: 100 },
  { x: 640, y: 100 },
  { x: 340, y: 240 },
  { x: 490, y: 240 },
  { x: 640, y: 240 },
  { x: 340, y: 380 },
  { x: 490, y: 380 },
  { x: 640, y: 380 },
];

function nextAddSpot(parts: Project['parts']): { x: number; y: number } {
  const free = ADD_SPOTS.find((spot) =>
    parts.every(
      (part) => Math.abs(part.x - spot.x) >= 140 || Math.abs(part.y - spot.y) >= 120,
    ),
  );
  return free ?? ADD_SPOTS[parts.length % ADD_SPOTS.length];
}

function readInitialProject(): InitialProject {
  try {
    const stored = loadStoredProject();
    if (!stored) {
      return { project: blinkExample(), notice: null, backupAvailable: hasStoredBackup() };
    }
    if (!stored.ok) {
      return {
        project: blinkExample(),
        notice: `Could not load the saved project: ${stored.error}. A backup was kept in local storage.`,
        backupAvailable: hasStoredBackup(),
      };
    }
    return {
      project: stored.project,
      notice: stored.warnings[0] ?? null,
      backupAvailable: hasStoredBackup(),
    };
  } catch (error) {
    return {
      project: blinkExample(),
      notice: error instanceof Error ? error.message : 'Could not read local storage.',
      backupAvailable: hasStoredBackup(),
    };
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function compilerAssetsCached(): boolean {
  try {
    return localStorage.getItem('iotsim.compiler.cached') === '1';
  } catch {
    return false;
  }
}

function markCompilerAssetsCached(): void {
  try {
    localStorage.setItem('iotsim.compiler.cached', '1');
  } catch {
    // A missing flag only means the download note is shown again.
  }
}

export default function App() {
  const initialRef = useRef<InitialProject | null>(null);
  if (!initialRef.current) initialRef.current = readInitialProject();
  const initial = initialRef.current;

  const [project, setProject] = useState<Project>(initial.project);
  const [selection, setSelection] = useState<Selection>(null);
  const [status, setStatus] = useState<SimStatus>('idle');
  const [diagnostics, setDiagnostics] = useState<CompileDiagnostic[]>([]);
  const [compileMessage, setCompileMessage] = useState('');
  const [compileSeconds, setCompileSeconds] = useState(0);
  const [serial, setSerial] = useState('');
  const [simState, setSimState] = useState<SimState>(EMPTY_SIM_STATE);
  const [buttonStates, setButtonStates] = useState<Record<string, boolean>>({});
  const [flash, setFlash] = useState<{ bytes: number; fits: boolean } | null>(null);
  const [hasBuild, setHasBuild] = useState(false);
  const [notice, setNotice] = useState<string | null>(initial.notice);
  const [backupAvailable, setBackupAvailable] = useState(initial.backupAvailable);
  const [view, setView] = useState<AppView>('bench');
  const [samplesPartFilter, setSamplesPartFilter] = useState<string | null>(null);

  const simRef = useRef<SimulationClient | null>(null);
  const lastBuildRef = useRef<{ hex: string; config: SimConfig } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const runIdRef = useRef(0);
  const compilingRef = useRef(false);
  // Mirrors the sketch in the project so that editor round-trips (which do
  // not change anything) can be told apart from a real edit.
  const sketchRef = useRef(initial.project.sketch);

  const issues = useMemo(() => wiringIssues(project), [project]);

  const haltSimulation = useCallback(() => {
    simRef.current?.stop();
    simRef.current = null;
  }, []);

  const resetVisuals = useCallback(() => {
    setSimState(EMPTY_SIM_STATE);
    setButtonStates({});
  }, []);

  /**
   * Throw away a build that is on its way. Without this an edit made while the
   * compiler was busy would still start the stale firmware.
   */
  const invalidateRun = useCallback(() => {
    runIdRef.current += 1;
    compilingRef.current = false;
    setStatus((current) => (current === 'compiling' ? 'idle' : current));
  }, []);

  const stopForEdit = useCallback(() => {
    invalidateRun();
    haltSimulation();
    setStatus('idle');
    resetVisuals();
    lastBuildRef.current = null;
    setHasBuild(false);
  }, [haltSimulation, invalidateRun, resetVisuals]);

  const startSimulation = useCallback(
    (hex: string, config: SimConfig) => {
      haltSimulation();
      setSerial('');
      resetVisuals();
      const simulation = new SimulationClient({
        onState: (state) => setSimState(state),
        onSerial: (text) =>
          setSerial((current) => {
            const next = current + text;
            return next.length > 120_000 ? next.slice(-120_000) : next;
          }),
        onError: (message) => {
          setStatus('error');
          setCompileMessage(message);
        },
      });
      simRef.current = simulation;
      simulation.start(hex, config);
      setStatus('running');
    },
    [haltSimulation, resetVisuals],
  );

  const handleRun = useCallback(async () => {
    // Guard against a second compile while one is already running.
    if (compilingRef.current) return;
    compilingRef.current = true;
    runIdRef.current += 1;
    const runId = runIdRef.current;
    haltSimulation();
    setStatus('compiling');
    setDiagnostics([]);
    setCompileMessage(
      compilerAssetsCached()
        ? 'Compiling in your browser…'
        : 'Compiling in your browser… the first run downloads about 53 MB of compiler assets, then caches them.',
    );
    setSerial('');
    resetVisuals();

    const config = toSimConfig(project);
    const result = await compileSketch(project.sketch);
    if (runId !== runIdRef.current) return;
    compilingRef.current = false;

    if (!result.ok) {
      setStatus('error');
      setDiagnostics(result.diagnostics);
      setCompileMessage(result.message);
      return;
    }

    setFlash({ bytes: result.flashBytes, fits: result.fitsTarget });
    if (!result.fitsTarget) {
      setStatus('error');
      setCompileMessage(
        `Sketch is ${result.flashBytes.toLocaleString()} bytes, over the 32,256-byte application budget.`,
      );
      return;
    }

    markCompilerAssetsCached();
    lastBuildRef.current = { hex: result.hex, config };
    setHasBuild(true);
    setCompileMessage('');
    startSimulation(result.hex, config);
  }, [haltSimulation, project, resetVisuals, startSimulation]);

  const handleStop = useCallback(() => {
    invalidateRun();
    haltSimulation();
    setStatus('stopped');
    resetVisuals();
  }, [haltSimulation, invalidateRun, resetVisuals]);

  const handleReset = useCallback(() => {
    const build = lastBuildRef.current;
    if (!build) {
      void handleRun();
      return;
    }
    startSimulation(build.hex, build.config);
  }, [handleRun, startSimulation]);

  const handleMove = useCallback((id: string, x: number, y: number) => {
    // Parts may not leave the bench, so the coordinates are clamped.
    const nextX = Math.max(0, Math.round(x));
    const nextY = Math.max(0, Math.round(y));
    setProject((current) => {
      if (id === current.board.id) {
        if (current.board.x === nextX && current.board.y === nextY) return current;
        return { ...current, board: { ...current.board, x: nextX, y: nextY } };
      }
      return {
        ...current,
        parts: current.parts.map((part) =>
          part.id === id ? { ...part, x: nextX, y: nextY } : part,
        ),
      };
    });
  }, []);

  const handleAddPart = useCallback(
    (type: PartType, x: number, y: number) => {
      if (type === 'arduino-uno') {
        setSelection({ kind: 'board' });
        return;
      }
      stopForEdit();
      const part = createPart(type, Math.max(0, x), Math.max(0, y));
      setProject((current) => ({ ...current, parts: [...current.parts, part] }));
      setSelection({ kind: 'part', id: part.id });
      window.requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>(`[data-part-id="${part.id}"]`)
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      });
    },
    [stopForEdit],
  );

  const handleDeletePart = useCallback(
    (id: string) => {
      stopForEdit();
      setProject((current) => ({
        ...current,
        parts: current.parts.filter((part) => part.id !== id),
        wires: current.wires.filter(
          (wire) => wire.from.part !== id && wire.to.part !== id,
        ),
      }));
      setSelection(null);
    },
    [stopForEdit],
  );

  const handleAddWire = useCallback(
    (from: { part: string; pin: string }, to: { part: string; pin: string }) => {
      const endpointExists = (endpoint: { part: string; pin: string }): boolean => {
        if (endpoint.part === project.board.id) {
          return PART_DEFS['arduino-uno'].pins.includes(endpoint.pin);
        }
        const part = project.parts.find((candidate) => candidate.id === endpoint.part);
        if (!part) return false;
        const definition = PART_DEFS[part.type];
        return Boolean(definition && definition.pins.includes(endpoint.pin));
      };

      // A wire may only join pins that really exist, otherwise the saved
      // project would fail to load again.
      if (!endpointExists(from) || !endpointExists(to)) {
        setNotice('That pin is no longer on the bench, so no wire was drawn.');
        return;
      }

      const existing = project.wires.some(
        (wire) =>
          (wire.from.part === from.part &&
            wire.from.pin === from.pin &&
            wire.to.part === to.part &&
            wire.to.pin === to.pin) ||
          (wire.from.part === to.part &&
            wire.from.pin === to.pin &&
            wire.to.part === from.part &&
            wire.to.pin === from.pin),
      );
      if (existing) {
        setNotice('Those two pins are already connected.');
        return;
      }

      const ground = (endpoint: { part: string; pin: string }) =>
        endpoint.part === project.board.id && isGroundPin(endpoint.pin);
      const wire = {
        id: newId('w'),
        from,
        to,
        color: ground(from) || ground(to) ? '#475569' : '#22c55e',
      };
      stopForEdit();
      setProject((current) => ({ ...current, wires: [...current.wires, wire] }));
      setSelection({ kind: 'wire', id: wire.id });
    },
    [project.board.id, project.parts, project.wires, stopForEdit],
  );

  const handleDeleteWire = useCallback(
    (id: string) => {
      stopForEdit();
      setProject((current) => ({
        ...current,
        wires: current.wires.filter((wire) => wire.id !== id),
      }));
      setSelection(null);
    },
    [stopForEdit],
  );

  const handleUpdatePart = useCallback(
    (id: string, key: string, value: PropertyValue) => {
      setProject((current) => ({
        ...current,
        parts: current.parts.map((part) =>
          part.id === id
            ? { ...part, properties: { ...part.properties, [key]: value } }
            : part,
        ),
      }));
      const build = lastBuildRef.current;
      if (build) {
        build.config = {
          ...build.config,
          parts: build.config.parts.map((part) =>
            part.id === id
              ? { ...part, properties: { ...part.properties, [key]: value } }
              : part,
          ),
        };
      }
      simRef.current?.updatePart(id, { [key]: value });
    },
    [],
  );

  const handlePoke = useCallback(
    (id: string) => {
      const part = project.parts.find((candidate) => candidate.id === id);
      if (!part) return;
      const def = PART_DEFS[part.type];
      if (!def) return;
      if (def.sim.kind === 'analog-sensor') {
        const level = Number(part.properties.level ?? 50);
        handleUpdatePart(id, 'level', (level + 15) % 101);
      } else if (def.sim.kind === 'digital-sensor') {
        handleUpdatePart(id, 'active', !Boolean(part.properties.active));
      }
    },
    [handleUpdatePart, project.parts],
  );

  const handleButton = useCallback((id: string, pressed: boolean) => {
    setButtonStates((current) => ({ ...current, [id]: pressed }));
    simRef.current?.setButton(id, pressed);
  }, []);

  const handleKey = useCallback(
    (id: string, row: number, column: number, pressed: boolean) => {
      simRef.current?.setKeypad(id, row, column, pressed);
    },
    [],
  );

  const handleJoystick = useCallback((id: string, pressed: boolean) => {
    setButtonStates((current) => ({ ...current, [id]: pressed }));
    simRef.current?.setJoystick(id, pressed);
  }, []);

  const loadProject = useCallback(
    (next: Project) => {
      invalidateRun();
      haltSimulation();
      sketchRef.current = next.sketch;
      setProject(next);
      setSelection(null);
      setStatus('idle');
      setDiagnostics([]);
      setCompileMessage('');
      setSerial('');
      setFlash(null);
      resetVisuals();
      lastBuildRef.current = null;
      setHasBuild(false);
    },
    [haltSimulation, invalidateRun, resetVisuals],
  );

  const handleExample = useCallback(
    (id: string) => {
      const example = EXAMPLES.find((candidate) => candidate.id === id);
      if (!example) return;
      // Loading an example replaces whatever is on the bench.
      if (
        project.parts.length > 0 &&
        !window.confirm(`Load "${example.name}"? The current bench will be replaced.`)
      ) {
        return;
      }
      loadProject(example.create());
      setNotice(null);
    },
    [loadProject, project.parts.length],
  );

  const handleView = useCallback((next: AppView) => {
    // The sample filter belongs to the sketchbook, not to the bench.
    if (next !== 'samples') setSamplesPartFilter(null);
    setView(next);
  }, []);

  const handleSeeSamples = useCallback((partType: string) => {
    setSamplesPartFilter(partType);
    setView('samples');
  }, []);

  const handleAddFromGallery = useCallback(
    (type: PartType) => {
      const spot = nextAddSpot(project.parts);
      handleAddPart(type, spot.x, spot.y);
      setView('bench');
    },
    [handleAddPart, project.parts],
  );

  const handleLoadSample = useCallback(
    (sample: Sample) => {
      const next = sample.create();
      if (
        next.parts.length > 0 &&
        !window.confirm(`Load "${sample.name}"? The current bench will be replaced.`)
      ) {
        return;
      }
      loadProject(next);
      setNotice(null);
      setView('bench');
    },
    [loadProject],
  );

  const handleSketchChange = useCallback(
    (value: string) => {
      // The editor also reports the value back when it is filled in
      // programmatically (loading an example, restoring a project). Only a
      // real edit may throw away a build that is on its way.
      if (sketchRef.current === value) return;
      sketchRef.current = value;
      invalidateRun();
      setProject((current) =>
        current.sketch === value ? current : { ...current, sketch: value },
      );
      lastBuildRef.current = null;
      setHasBuild(false);
    },
    [invalidateRun],
  );

  const handleNameChange = useCallback((name: string) => {
    setProject((current) => ({ ...current, name }));
  }, []);

  const handleImportFile = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      if (file.size > MAX_PROJECT_BYTES) {
        setNotice('That file is larger than the 2 MiB project limit.');
        return;
      }
      const text = await file.text();
      const result = parseProjectJson(text);
      if (!result.ok) {
        setNotice(`Import failed: ${result.error}`);
        return;
      }
      if (
        project.parts.length > 0 &&
        !window.confirm('Import this project? The current bench will be replaced.')
      ) {
        return;
      }
      loadProject(result.project);
      setNotice(result.warnings[0] ?? null);
    },
    [loadProject, project.parts.length],
  );

  const handleExport = useCallback(() => {
    const json = JSON.stringify(project, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${slugify(project.name) || 'iotsim-project'}.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [project]);

  const handleRestoreBackup = useCallback(() => {
    const backup = loadStoredBackup();
    if (!backup) {
      setNotice('There is no recoverable backup.');
      return;
    }
    if (!backup.ok) {
      setNotice(`The backup cannot be read either: ${backup.error}`);
      return;
    }
    loadProject(backup.project);
    clearStoredBackup();
    setBackupAvailable(false);
    setNotice(backup.warnings[0] ?? 'Restored the backup copy of your project.');
  }, [loadProject]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const result = saveStoredProject(project);
      if (!result.ok) setNotice(result.error ?? 'Autosave failed');
    }, 500);
    return () => window.clearTimeout(timer);
  }, [project]);

  useEffect(() => {
    if (status !== 'compiling') {
      setCompileSeconds(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setCompileSeconds(Math.round((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (view !== 'bench') return;
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          'input, textarea, select, [contenteditable="true"], .monaco-editor',
        )
      ) {
        return;
      }
      if (selection?.kind === 'part') {
        event.preventDefault();
        handleDeletePart(selection.id);
      } else if (selection?.kind === 'wire') {
        event.preventDefault();
        handleDeleteWire(selection.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, selection, handleDeletePart, handleDeleteWire]);

  useEffect(() => () => haltSimulation(), [haltSimulation]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (view !== 'bench') return;
      if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return;
      // Capture phase: the editor swallows the key otherwise.
      event.preventDefault();
      event.stopPropagation();
      void handleRun();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleRun, view]);

  return (
    <div className="app" data-status={status}>
      <Toolbar
        view={view}
        name={project.name}
        status={status}
        flash={flash}
        d13={simState.d13}
        canReset={hasBuild}
        compileSeconds={compileSeconds}
        onView={handleView}
        onNameChange={handleNameChange}
        onRun={() => void handleRun()}
        onStop={handleStop}
        onReset={handleReset}
        onExample={handleExample}
        onExport={handleExport}
        onImport={() => importInputRef.current?.click()}
      />

      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          {backupAvailable && (
            <button type="button" className="notice-action" onClick={handleRestoreBackup}>
              Restore backup
            </button>
          )}
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}

      {view === 'bench' ? (
        <main className="workspace">
          <div className="left-pane">
            <Palette
              onAdd={(type) => {
                const spot = nextAddSpot(project.parts);
                handleAddPart(type, spot.x, spot.y);
              }}
              onSelect={setSelection}
              onExample={handleExample}
              onBrowseParts={() => handleView('parts')}
              onBrowseSamples={() => handleView('samples')}
            />
            <Inspector
              project={project}
              selection={selection}
              simState={simState}
              issues={issues}
              onUpdatePart={handleUpdatePart}
              onDeletePart={handleDeletePart}
              onDeleteWire={handleDeleteWire}
            />
          </div>

          <Canvas
            project={project}
            selection={selection}
            simState={simState}
            buttonStates={buttonStates}
            onMove={handleMove}
            onSelect={setSelection}
            onDeletePart={handleDeletePart}
            onAddPart={handleAddPart}
            onAddWire={handleAddWire}
            onButton={handleButton}
            onKey={handleKey}
            onJoystick={handleJoystick}
            onProperty={handleUpdatePart}
            onPoke={handlePoke}
          />

          <div className="right-pane">
            <EditorPane
              sketch={project.sketch}
              diagnostics={diagnostics}
              compileMessage={compileMessage}
              status={status}
              onChange={handleSketchChange}
            />
            <SerialMonitor text={serial} onClear={() => setSerial('')} />
          </div>
        </main>
      ) : (
        <main className="page-view" data-testid={`view-${view}`}>
          {view === 'parts' ? (
            <PartsGallery
              onBack={() => handleView('bench')}
              onAddPart={handleAddFromGallery}
              onSeeSamples={handleSeeSamples}
            />
          ) : (
            <SamplesGallery
              partFilter={samplesPartFilter}
              onPartFilter={setSamplesPartFilter}
              onLoad={handleLoadSample}
              onBack={() => handleView('bench')}
            />
          )}
        </main>
      )}

      <footer className="app-footer">
        <span>Uno · ATmega328P · 16 MHz · firmware compiled and emulated locally</span>
        <span>
          Compiler assets are GPLv3 and excluded from the repository ·{' '}
          <a href="https://github.com/rahulcvwebsitehosting/iotsim#readme">About</a>
        </span>
      </footer>

      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        hidden
        data-testid="import-input"
        onChange={(event) => void handleImportFile(event)}
      />
    </div>
  );
}
