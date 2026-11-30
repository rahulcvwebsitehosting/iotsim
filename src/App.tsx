import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompileDiagnostic } from './compiler/diagnostics';
import { compileSketch } from './compiler/compilerClient';
import {
  createPart,
  loadStoredProject,
  newId,
  parseProjectJson,
  saveStoredProject,
} from './model/project';
import {
  MAX_PROJECT_BYTES,
  type PartType,
  type Project,
} from './model/types';
import { EXAMPLES, blinkExample } from './model/examples';
import type { Selection } from './model/selection';
import { isGroundPin } from './board/uno';
import { toSimConfig } from './simulation/config';
import { SimulationClient } from './simulation/client';
import type { SimConfig, SimState } from './simulation/messages';
import { Palette } from './components/Palette';
import { Canvas } from './components/Canvas';
import { Inspector } from './components/Inspector';
import { SerialMonitor } from './components/SerialMonitor';
import { Toolbar, type SimStatus } from './components/Toolbar';
import { EditorPane } from './components/EditorPane';

interface InitialProject {
  project: Project;
  notice: string | null;
}

function readInitialProject(): InitialProject {
  try {
    const stored = loadStoredProject();
    if (!stored) return { project: blinkExample(), notice: null };
    if (!stored.ok) {
      return {
        project: blinkExample(),
        notice: `Could not load the saved project: ${stored.error}. A backup was kept in local storage.`,
      };
    }
    return { project: stored.project, notice: null };
  } catch (error) {
    return {
      project: blinkExample(),
      notice: error instanceof Error ? error.message : 'Could not read local storage.',
    };
  }
}

const EMPTY_SIM_STATE: SimState = { leds: {}, d13: false };

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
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
  const [serial, setSerial] = useState('');
  const [simState, setSimState] = useState<SimState>(EMPTY_SIM_STATE);
  const [buttonStates, setButtonStates] = useState<Record<string, boolean>>({});
  const [flash, setFlash] = useState<{ bytes: number; fits: boolean } | null>(null);
  const [hasBuild, setHasBuild] = useState(false);
  const [notice, setNotice] = useState<string | null>(initial.notice);

  const simRef = useRef<SimulationClient | null>(null);
  const lastBuildRef = useRef<{ hex: string; config: SimConfig } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const runIdRef = useRef(0);

  const haltSimulation = useCallback(() => {
    simRef.current?.stop();
    simRef.current = null;
  }, []);

  const resetVisuals = useCallback(() => {
    setSimState(EMPTY_SIM_STATE);
    setButtonStates({});
  }, []);

  const stopForEdit = useCallback(() => {
    haltSimulation();
    setStatus('idle');
    resetVisuals();
    lastBuildRef.current = null;
    setHasBuild(false);
  }, [haltSimulation, resetVisuals]);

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
    runIdRef.current += 1;
    const runId = runIdRef.current;
    haltSimulation();
    setStatus('compiling');
    setDiagnostics([]);
    setCompileMessage(
      'Compiling in your browser… the first run downloads about 53 MB of compiler assets, then caches them.',
    );
    setSerial('');
    resetVisuals();

    const config = toSimConfig(project);
    const result = await compileSketch(project.sketch);
    if (runId !== runIdRef.current) return;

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

    lastBuildRef.current = { hex: result.hex, config };
    setHasBuild(true);
    setCompileMessage('');
    startSimulation(result.hex, config);
  }, [haltSimulation, project, resetVisuals, startSimulation]);

  const handleStop = useCallback(() => {
    runIdRef.current += 1;
    haltSimulation();
    setStatus('stopped');
    resetVisuals();
  }, [haltSimulation, resetVisuals]);

  const handleReset = useCallback(() => {
    const build = lastBuildRef.current;
    if (!build) {
      void handleRun();
      return;
    }
    startSimulation(build.hex, build.config);
  }, [handleRun, startSimulation]);

  const handleMove = useCallback((id: string, x: number, y: number) => {
    setProject((current) => {
      if (id === current.board.id) {
        if (current.board.x === x && current.board.y === y) return current;
        return { ...current, board: { ...current.board, x, y } };
      }
      return {
        ...current,
        parts: current.parts.map((part) =>
          part.id === id ? { ...part, x, y } : part,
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
      const part = createPart(type, x, y);
      setProject((current) => ({ ...current, parts: [...current.parts, part] }));
      setSelection({ kind: 'part', id: part.id });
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
    [project.board.id, project.wires, stopForEdit],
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
    (id: string, key: string, value: string | number | boolean) => {
      setProject((current) => ({
        ...current,
        parts: current.parts.map((part) =>
          part.id === id
            ? { ...part, properties: { ...part.properties, [key]: value } }
            : part,
        ),
      }));
    },
    [],
  );

  const handleButton = useCallback((id: string, pressed: boolean) => {
    setButtonStates((current) => ({ ...current, [id]: pressed }));
    simRef.current?.setButton(id, pressed);
  }, []);

  const loadProject = useCallback(
    (next: Project) => {
      runIdRef.current += 1;
      haltSimulation();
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
    [haltSimulation, resetVisuals],
  );

  const handleExample = useCallback(
    (id: string) => {
      const example = EXAMPLES.find((candidate) => candidate.id === id);
      if (!example) return;
      loadProject(example.create());
      setNotice(null);
    },
    [loadProject],
  );

  const handleSketchChange = useCallback((value: string) => {
    setProject((current) =>
      current.sketch === value ? current : { ...current, sketch: value },
    );
    lastBuildRef.current = null;
    setHasBuild(false);
  }, []);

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
      loadProject(result.project);
      setNotice(null);
    },
    [loadProject],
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

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const result = saveStoredProject(project);
      if (!result.ok) setNotice(result.error ?? 'Autosave failed');
    }, 500);
    return () => window.clearTimeout(timer);
  }, [project]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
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
  }, [selection, handleDeletePart, handleDeleteWire]);

  useEffect(() => () => haltSimulation(), [haltSimulation]);

  return (
    <div className="app">
      <Toolbar
        name={project.name}
        status={status}
        flash={flash}
        d13={simState.d13}
        canReset={hasBuild}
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
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}

      <main className="workspace">
        <div className="left-pane">
          <Palette
            onAdd={(type) => {
              const offset = project.parts.length;
              handleAddPart(
                type,
                360 + (offset % 3) * 150,
                140 + (Math.floor(offset / 3) % 3) * 150,
              );
            }}
            onSelect={setSelection}
            onExample={handleExample}
          />
          <Inspector
            project={project}
            selection={selection}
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
