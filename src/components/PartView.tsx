import { useEffect, useRef } from 'react';
import { getPartDef } from '../model/parts';
import type { LedVisual } from '../simulation/messages';
import type { PartType, PinInfo } from '../model/types';
import type { Selection } from '../model/selection';

interface PartViewProps {
  id: string;
  type: PartType;
  x: number;
  y: number;
  selected: boolean;
  properties?: Record<string, string | number | boolean>;
  led?: LedVisual;
  pressed?: boolean;
  deletable?: boolean;
  onMove: (id: string, x: number, y: number) => void;
  onSelect: (selection: Selection) => void;
  onDelete?: (id: string) => void;
  onPins: (id: string, pins: PinInfo[]) => void;
  onButton?: (id: string, pressed: boolean) => void;
}

type WokwiElement = HTMLElement & {
  value?: boolean | string;
  brightness?: number;
  color?: string;
  pressed?: boolean;
  label?: string;
  pinInfo?: PinInfo[];
};

export function PartView({
  id,
  type,
  x,
  y,
  selected,
  properties = {},
  led,
  pressed = false,
  deletable = false,
  onMove,
  onSelect,
  onDelete,
  onPins,
  onButton,
}: PartViewProps) {
  const def = getPartDef(type);
  const bodyRef = useRef<HTMLDivElement>(null);
  const elementRef = useRef<HTMLElement | null>(null);
  const onPinsRef = useRef(onPins);
  const onButtonRef = useRef(onButton);
  onPinsRef.current = onPins;
  onButtonRef.current = onButton;

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const element = document.createElement(def.tag) as WokwiElement;
    element.style.display = 'block';
    body.replaceChildren(element);
    elementRef.current = element;

    let disposed = false;
    const readPins = () => {
      if (disposed) return;
      const info = element.pinInfo;
      if (info && info.length) {
        onPinsRef.current(
          id,
          info.map((pin) => ({ name: pin.name, x: pin.x, y: pin.y })),
        );
      }
    };

    void customElements.whenDefined(def.tag).then(() => {
      if (disposed) return;
      readPins();
      element.addEventListener('pininfo-change', readPins);
      requestAnimationFrame(readPins);
    });

    return () => {
      disposed = true;
      element.removeEventListener('pininfo-change', readPins);
      element.remove();
      elementRef.current = null;
    };
  }, [def.tag, id]);

  useEffect(() => {
    const element = elementRef.current as WokwiElement | null;
    if (!element) return;
    if (type === 'wokwi-led') {
      element.value = Boolean(led?.on);
      element.brightness = led?.brightness ?? 0;
      element.color = String(properties.color ?? 'red');
    } else if (type === 'wokwi-resistor') {
      element.value = String(properties.value ?? '220');
    } else if (type === 'wokwi-pushbutton') {
      element.pressed = pressed;
      element.label = String(properties.label ?? '');
    }
  }, [type, led, pressed, properties]);

  useEffect(() => {
    const element = elementRef.current;
    if (!element || type !== 'wokwi-pushbutton') return;
    const press = () => onButtonRef.current?.(id, true);
    const release = () => onButtonRef.current?.(id, false);
    element.addEventListener('button-press', press);
    element.addEventListener('button-release', release);
    const cancel = () => onButtonRef.current?.(id, false);
    window.addEventListener('pointerup', cancel);
    return () => {
      element.removeEventListener('button-press', press);
      element.removeEventListener('button-release', release);
      window.removeEventListener('pointerup', cancel);
    };
  }, [type, id]);

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(type === 'arduino-uno' ? { kind: 'board' } : { kind: 'part', id });
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = x;
    const originY = y;

    const move = (pointer: PointerEvent) => {
      const nextX = Math.round((originX + pointer.clientX - startX) / 10) * 10;
      const nextY = Math.round((originY + pointer.clientY - startY) / 10) * 10;
      onMove(id, nextX, nextY);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const className = [
    'part',
    type === 'arduino-uno' ? 'part-board' : '',
    selected ? 'selected' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={className}
      style={{ left: x, top: y }}
      data-part-id={id}
      data-part-type={type}
      data-state={type === 'wokwi-led' ? (led?.on ? 'on' : 'off') : undefined}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(type === 'arduino-uno' ? { kind: 'board' } : { kind: 'part', id });
      }}
    >
      <div className="part-head" onPointerDown={startDrag} title="Drag to move">
        <span className="part-title">{def.label}</span>
        {deletable && (
          <button
            type="button"
            className="part-delete"
            aria-label={`Delete ${def.label}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onDelete?.(id);
            }}
          >
            ×
          </button>
        )}
      </div>
      <div className="part-body" ref={bodyRef} />
    </div>
  );
}
