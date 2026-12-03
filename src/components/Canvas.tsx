import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Project, PartType, PinInfo, PropertyValue } from '../model/types';
import type { Selection } from '../model/selection';
import { isPartType, PART_DEFS } from '../model/parts';
import type { SimState } from '../simulation/messages';
import { isGroundPin, isPowerPin } from '../board/uno';
import { PartView } from './PartView';
import { CANVAS_HEIGHT, CANVAS_WIDTH, PART_HEADER_HEIGHT } from './layout';

interface CanvasProps {
  project: Project;
  selection: Selection;
  simState: SimState;
  buttonStates: Record<string, boolean>;
  onMove: (id: string, x: number, y: number) => void;
  onSelect: (selection: Selection) => void;
  onDeletePart: (id: string) => void;
  onAddPart: (type: PartType, x: number, y: number) => void;
  onAddWire: (from: { part: string; pin: string }, to: { part: string; pin: string }) => void;
  onButton: (id: string, pressed: boolean) => void;
  onKey: (id: string, row: number, column: number, pressed: boolean) => void;
  onJoystick: (id: string, pressed: boolean) => void;
  onProperty: (id: string, key: string, value: PropertyValue) => void;
  onPoke: (id: string) => void;
}

interface ScenePin {
  partId: string;
  partType: PartType;
  name: string;
  x: number;
  y: number;
}

function pinKey(partId: string, pin: string): string {
  return `${partId}:${pin}`;
}

function samePins(a: PinInfo[] | undefined, b: PinInfo[]): boolean {
  if (!a || a.length !== b.length) return false;
  return a.every(
    (pin, index) =>
      pin.name === b[index].name && pin.x === b[index].x && pin.y === b[index].y,
  );
}

function wirePath(x1: number, y1: number, x2: number, y2: number): string {
  const direction = x2 >= x1 ? 1 : -1;
  const bend = Math.max(50, Math.min(220, Math.abs(x2 - x1) * 0.45 + 40));
  return `M ${x1} ${y1} C ${x1 + direction * bend} ${y1}, ${x2 - direction * bend} ${y2}, ${x2} ${y2}`;
}

export function Canvas({
  project,
  selection,
  simState,
  buttonStates,
  onMove,
  onSelect,
  onDeletePart,
  onAddPart,
  onAddWire,
  onButton,
  onKey,
  onJoystick,
  onProperty,
  onPoke,
}: CanvasProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [pinCache, setPinCache] = useState<Record<string, PinInfo[]>>({});
  const [pending, setPending] = useState<{ part: string; pin: string } | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);

  // A half-drawn wire must not survive the part it started on.
  useEffect(() => {
    if (!pending) return;
    const exists =
      pending.part === project.board.id ||
      project.parts.some((part) => part.id === pending.part);
    if (!exists) {
      setPending(null);
      setPointer(null);
    }
  }, [pending, project.board.id, project.parts]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !pending) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], .monaco-editor')) {
        return;
      }
      setPending(null);
      setPointer(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pending]);

  const onPins = useCallback((id: string, pins: PinInfo[]) => {
    setPinCache((current) => {
      if (samePins(current[id], pins)) return current;
      return { ...current, [id]: pins };
    });
  }, []);

  const allPins = useMemo<ScenePin[]>(() => {
    const pins: ScenePin[] = [];
    const append = (
      partId: string,
      type: PartType,
      x: number,
      y: number,
      info: PinInfo[] | undefined,
    ) => {
      for (const pin of info ?? []) {
        pins.push({
          partId,
          partType: type,
          name: pin.name,
          x: x + pin.x,
          y: y + PART_HEADER_HEIGHT + pin.y,
        });
      }
    };
    append(
      project.board.id,
      'arduino-uno',
      project.board.x,
      project.board.y,
      pinCache[project.board.id],
    );
    for (const part of project.parts) {
      append(part.id, part.type, part.x, part.y, pinCache[part.id]);
    }
    return pins;
  }, [pinCache, project.board, project.parts]);

  const pinByKey = useMemo(() => {
    const map = new Map<string, ScenePin>();
    for (const pin of allPins) map.set(pinKey(pin.partId, pin.name), pin);
    return map;
  }, [allPins]);

  const scenePoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const handlePinClick = (partId: string, pin: string) => {
    if (!pending) {
      setPending({ part: partId, pin });
      const scenePin = pinByKey.get(pinKey(partId, pin));
      if (scenePin) setPointer({ x: scenePin.x, y: scenePin.y });
      return;
    }
    if (pending.part === partId && pending.pin === pin) {
      setPending(null);
      setPointer(null);
      return;
    }
    onAddWire(pending, { part: partId, pin });
    setPending(null);
    setPointer(null);
  };

  const pendingPin = pending ? pinByKey.get(pinKey(pending.part, pending.pin)) : undefined;

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const type = event.dataTransfer.getData('application/x-iotsim-part');
    if (!isPartType(type) || type === 'arduino-uno') return;
    const point = scenePoint(event.clientX, event.clientY);
    const x = Math.max(0, Math.round((point.x - 30) / 10) * 10);
    const y = Math.max(0, Math.round((point.y - 20) / 10) * 10);
    onAddPart(type, x, y);
  };

  return (
    <div className="canvas-scroll">
      <div
        className="canvas"
        ref={canvasRef}
        style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('application/x-iotsim-part')) {
            event.preventDefault();
          }
        }}
        onDrop={handleDrop}
        onPointerMove={(event) => {
          if (pending) setPointer(scenePoint(event.clientX, event.clientY));
        }}
        onClick={(event) => {
          const target = event.target as HTMLElement;
          if (target === event.currentTarget || target.classList.contains('canvas-grid')) {
            setPending(null);
            setPointer(null);
            onSelect(null);
          }
        }}
      >
        <div className="canvas-grid" />

        <PartView
          id={project.board.id}
          type="arduino-uno"
          x={project.board.x}
          y={project.board.y}
          selected={selection?.kind === 'board'}
          simState={simState}
          onMove={onMove}
          onSelect={onSelect}
          onPins={onPins}
        />

        {project.parts.map((part) => (
          <PartView
            key={part.id}
            id={part.id}
            type={part.type}
            x={part.x}
            y={part.y}
            selected={selection?.kind === 'part' && selection.id === part.id}
            properties={part.properties}
            simState={simState}
            pressed={Boolean(buttonStates[part.id])}
            deletable
            onMove={onMove}
            onSelect={onSelect}
            onDelete={onDeletePart}
            onPins={onPins}
            onButton={onButton}
            onKey={onKey}
            onJoystick={onJoystick}
            onProperty={onProperty}
            onPoke={onPoke}
          />
        ))}

        <svg
          className="wire-layer"
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          aria-hidden="true"
        >
          {project.wires.map((wire) => {
            const from = pinByKey.get(pinKey(wire.from.part, wire.from.pin));
            const to = pinByKey.get(pinKey(wire.to.part, wire.to.pin));
            if (!from || !to) return null;
            const path = wirePath(from.x, from.y, to.x, to.y);
            const selected = selection?.kind === 'wire' && selection.id === wire.id;
            return (
              <g key={wire.id}>
                <path className="wire-hit" d={path} onClick={(event) => {
                  event.stopPropagation();
                  onSelect({ kind: 'wire', id: wire.id });
                }} />
                <path
                  className={`wire-path${selected ? ' selected' : ''}`}
                  d={path}
                  stroke={wire.color}
                />
              </g>
            );
          })}
          {pendingPin && pointer && (
            <path
              className="wire-draft"
              d={wirePath(pendingPin.x, pendingPin.y, pointer.x, pointer.y)}
            />
          )}
        </svg>

        <div className="pin-layer">
          {allPins.map((pin) => {
            const isGround = pin.partType === 'arduino-uno' && isGroundPin(pin.name);
            const isPower = pin.partType === 'arduino-uno' && isPowerPin(pin.name);
            const active = pending?.part === pin.partId && pending?.pin === pin.name;
            return (
              <button
                key={pinKey(pin.partId, pin.name)}
                type="button"
                className={[
                  'pin-hit',
                  isGround ? 'pin-ground' : '',
                  isPower ? 'pin-power' : '',
                  active ? 'pending' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{ left: pin.x, top: pin.y }}
                title={`${PART_DEFS[pin.partType].label} pin ${pin.name}`}
                aria-label={`Pin ${pin.name} on ${PART_DEFS[pin.partType].label}`}
                data-part-id={pin.partId}
                data-pin={pin.name}
                onClick={(event) => {
                  event.stopPropagation();
                  handlePinClick(pin.partId, pin.name);
                }}
              >
                <span className="pin-label">{pin.name}</span>
              </button>
            );
          })}
        </div>

        {pending && (
          <div className="wire-hint">
            Pick a second pin to finish the wire. Press Esc or click empty canvas to cancel.
          </div>
        )}
      </div>
    </div>
  );
}
