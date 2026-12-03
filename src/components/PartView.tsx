import { useEffect, useRef } from 'react';
import { getPartDef, type PartDefinition } from '../model/parts';
import type {
  LedVisual,
  LcdVisual,
  PixelVisual,
  RgbVisual,
  SensorVisual,
  SimState,
} from '../simulation/messages';
import type { PartType, PinInfo, PropertyValue } from '../model/types';
import type { Selection } from '../model/selection';

interface PartViewProps {
  id: string;
  type: PartType;
  x: number;
  y: number;
  selected: boolean;
  properties?: Record<string, PropertyValue>;
  simState: SimState;
  pressed?: boolean;
  deletable?: boolean;
  onMove: (id: string, x: number, y: number) => void;
  onSelect: (selection: Selection) => void;
  onDelete?: (id: string) => void;
  onPins: (id: string, pins: PinInfo[]) => void;
  onButton?: (id: string, pressed: boolean) => void;
  onKey?: (id: string, row: number, column: number, pressed: boolean) => void;
  onJoystick?: (id: string, pressed: boolean) => void;
  onProperty?: (id: string, key: string, value: PropertyValue) => void;
  onPoke?: (id: string) => void;
}

type WokwiElement = HTMLElement & {
  value?: boolean | string | number | number[];
  brightness?: number;
  color?: string;
  lightColor?: string | null;
  pressed?: boolean;
  label?: string;
  angle?: number;
  horn?: string;
  hasSignal?: boolean;
  text?: string;
  characters?: number[] | Uint8Array;
  font?: Uint8Array;
  backlight?: boolean;
  cursor?: boolean;
  blink?: boolean;
  cursorX?: number;
  cursorY?: number;
  values?: number[] | string;
  ledRed?: number;
  ledGreen?: number;
  ledBlue?: number;
  r?: number;
  g?: number;
  b?: number;
  xValue?: number;
  yValue?: number;
  pinInfo?: PinInfo[];
  setPixel?: (first: number, second: number | PixelVisual, third?: PixelVisual) => void;
  clearPixels?: () => void;
};

function moduleValue(simState: SimState, id: string): SensorVisual | undefined {
  return simState.sensors[id];
}

function ModuleGraphic({
  def,
  id,
  simState,
}: {
  def: PartDefinition;
  id: string;
  simState: SimState;
}) {
  const kind = def.sim.kind;
  const sensor = moduleValue(simState, id);
  const bars = simState.bars[id];
  const motor = simState.motors[id];

  if (kind === 'traffic') {
    const values = bars ?? [0, 0, 0];
    return (
      <div className="traffic-lamps" aria-hidden="true">
        {(['red', 'amber', 'green'] as const).map((color, index) => (
          <span
            key={color}
            className={`traffic-lamp lamp-${color}`}
            data-on={values[index] ? 'true' : 'false'}
          />
        ))}
      </div>
    );
  }

  if (kind === 'motor') {
    return (
      <div className="motor-face" data-on={motor ? 'true' : 'false'} aria-hidden="true">
        <span className="motor-blade blade-a" />
        <span className="motor-blade blade-b" />
        <span className="motor-hub" />
      </div>
    );
  }

  if (kind === 'buzzer') {
    return (
      <div className="speaker-face" data-on={simState.buzzers[id]?.active ? 'true' : 'false'} aria-hidden="true">
        <span className="speaker-cone" />
        <span className="speaker-wave wave-a" />
        <span className="speaker-wave wave-b" />
      </div>
    );
  }

  if (kind === 'analog-sensor' || kind === 'heartbeat' || kind === 'hc-sr04' || kind === 'dht22') {
    const value = sensor?.value ?? 0;
    const label =
      kind === 'hc-sr04'
        ? `${Math.round(value)} cm`
        : kind === 'dht22'
          ? `${value.toFixed(1)} C`
          : kind === 'heartbeat'
            ? `${Math.round(value)} bpm`
            : `${Math.round(value)}%`;
    return (
      <div className="module-meter" aria-hidden="true">
        <span className="module-meter-fill" style={{ width: `${Math.max(3, Math.min(100, value))}%` }} />
        <span className="module-meter-label">{label}</span>
      </div>
    );
  }

  if (kind === 'digital-sensor') {
    return (
      <div className="module-switch-state" data-on={sensor?.active ? 'true' : 'false'} aria-hidden="true">
        <span className="module-switch-dot" />
        <span>{sensor?.active ? 'TRIGGERED' : 'IDLE'}</span>
      </div>
    );
  }

  if (kind === 'keypad') {
    return (
      <div className="module-keypad" aria-hidden="true">
        {Array.from({ length: 12 }, (_, index) => (
          <span key={index} />
        ))}
      </div>
    );
  }

  if (kind === 'joystick') {
    return (
      <div className="module-stick" aria-hidden="true">
        <span className="module-stick-base" />
        <span className="module-stick-top" />
      </div>
    );
  }

  if (kind === 'lcd') {
    return (
      <div className="module-lcd-slot" aria-hidden="true">
        <span>1602</span>
      </div>
    );
  }

  return (
    <div className="module-chip" aria-hidden="true">
      <span className="module-chip-line" />
      <span className="module-chip-line short" />
      <span className="module-chip-pins" />
    </div>
  );
}

/**
 * The `wokwi-led` element only knows a handful of colours, so the extra
 * catalogue colours are mapped onto a body colour plus a custom glow.
 */
function ledColor(name: string): { body: string; glow: string | null } {
  switch (name) {
    case 'warm-white':
      return { body: 'white', glow: '#ffe7b3' };
    case 'uv':
      return { body: 'purple', glow: '#b98cff' };
    case 'red':
    case 'green':
    case 'blue':
    case 'yellow':
    case 'orange':
    case 'white':
      return { body: name, glow: null };
    default:
      return { body: 'red', glow: null };
  }
}

/** The LCD element draws bit 0 on the left, the HD44780 draws bit 4. */
function reverseFiveBits(value: number): number {
  const bits = value & 0x1f;
  return (
    ((bits & 0x01) << 4) |
    ((bits & 0x02) << 2) |
    (bits & 0x04) |
    ((bits & 0x08) >> 2) |
    ((bits & 0x10) >> 4)
  );
}

/** Build a font ROM with the custom CGRAM glyphs swapped in. */
function patchedFont(base: Uint8Array | undefined, glyphs: number[][]): Uint8Array {
  const font = base ? new Uint8Array(base) : new Uint8Array(256 * 8);
  glyphs.forEach((rows, index) => {
    if (!rows || index > 7) return;
    for (let row = 0; row < 8; row++) {
      const value = reverseFiveBits(rows[row] ?? 0);
      font[index * 8 + row] = value;
      font[(index + 8) * 8 + row] = value;
    }
  });
  return font;
}

function moduleSummary(def: PartDefinition, simState: SimState, id: string): string {
  const kind = def.sim.kind;
  const sensor = simState.sensors[id];
  if (kind === 'traffic') return 'RED / AMBER / GREEN';
  if (kind === 'motor') return simState.motors[id] ? 'SPINNING' : 'AT REST';
  if (kind === 'buzzer') return simState.buzzers[id]?.active ? 'SOUNDING' : 'QUIET';
  if (kind === 'analog-sensor') return sensor ? `${Math.round(sensor.value)}% DRIVE` : 'ANALOGUE';
  if (kind === 'digital-sensor') return sensor?.active ? 'CONTACT CLOSED' : 'CONTACT OPEN';
  if (kind === 'heartbeat') return sensor ? `${Math.round(sensor.value)} BPM` : 'PULSE';
  if (kind === 'hc-sr04') return sensor ? `${Math.round(sensor.value)} CM RANGE` : 'SONAR';
  if (kind === 'dht22') return sensor ? `${sensor.value.toFixed(1)} C / 55% RH` : 'CLIMATE';
  if (kind === 'keypad') return '4 x 4 MATRIX';
  if (kind === 'joystick') return 'X / Y / SELECT';
  if (kind === 'lcd') return 'HD44780';
  return def.category.toUpperCase();
}

export function PartView({
  id,
  type,
  x,
  y,
  selected,
  properties = {},
  simState,
  pressed = false,
  deletable = false,
  onMove,
  onSelect,
  onDelete,
  onPins,
  onButton,
  onKey,
  onJoystick,
  onProperty,
  onPoke,
}: PartViewProps) {
  const def = getPartDef(type);
  const bodyRef = useRef<HTMLDivElement>(null);
  const elementRef = useRef<WokwiElement | null>(null);
  const originalFontRef = useRef<Uint8Array | null>(null);
  const onPinsRef = useRef(onPins);
  const onButtonRef = useRef(onButton);
  const onKeyRef = useRef(onKey);
  const onJoystickRef = useRef(onJoystick);
  const onPropertyRef = useRef(onProperty);
  const propertiesRef = useRef(properties);
  onPinsRef.current = onPins;
  onButtonRef.current = onButton;
  onKeyRef.current = onKey;
  onJoystickRef.current = onJoystick;
  onPropertyRef.current = onProperty;
  propertiesRef.current = properties;

  const isBoard = type === 'arduino-uno';
  const led: LedVisual | undefined = simState.leds[id];
  const rgb: RgbVisual | undefined = simState.rgb[id];
  const sensor = simState.sensors[id];
  const relay = Boolean(simState.relays[id]);
  const motor = Boolean(simState.motors[id]);
  const buzzer = simState.buzzers[id];

  useEffect(() => {
    if (!def.tag) {
      if (def.pinLayout) {
        onPinsRef.current(
          id,
          def.pinLayout.map((pin) => ({ name: pin.name, x: pin.x, y: pin.y })),
        );
      }
      return;
    }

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

    const handleButtonPress = () => {
      if (def.sim.kind === 'joystick') {
        onJoystickRef.current?.(id, true);
        onPropertyRef.current?.(id, 'pressed', true);
        return;
      }
      onButtonRef.current?.(id, true);
    };
    const handleButtonRelease = () => {
      if (def.sim.kind === 'joystick') {
        onJoystickRef.current?.(id, false);
        onPropertyRef.current?.(id, 'pressed', false);
        return;
      }
      onButtonRef.current?.(id, false);
    };
    const handleInput = () => {
      if (def.sim.kind === 'pot') {
        onPropertyRef.current?.(id, 'value', Math.round(Number(element.value ?? 0)));
      } else if (def.sim.kind === 'switch') {
        onPropertyRef.current?.(id, 'position', Number(element.value ?? 0));
      } else if (def.sim.kind === 'joystick') {
        onPropertyRef.current?.(id, 'x', Number(element.xValue ?? 0));
        onPropertyRef.current?.(id, 'y', Number(element.yValue ?? 0));
      }
    };
    const handleSwitchChange = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail;
      const current = String(propertiesRef.current.values ?? '00000000').padEnd(8, '0');
      const index = Number(detail);
      if (!Number.isInteger(index) || index < 0 || index > 7) return;
      const next = current
        .split('')
        .map((value, position) => (position === index ? (value === '1' ? '0' : '1') : value))
        .join('');
      onPropertyRef.current?.(id, 'values', next);
    };
    const handleKeyDown = (event: Event) => {
      const detail = (event as CustomEvent<{ row: number; column: number }>).detail;
      if (detail) onKeyRef.current?.(id, detail.row, detail.column, true);
    };
    const handleKeyUp = (event: Event) => {
      const detail = (event as CustomEvent<{ row: number; column: number }>).detail;
      if (detail) onKeyRef.current?.(id, detail.row, detail.column, false);
    };

    if (def.sim.kind === 'button' || def.sim.kind === 'joystick') {
      element.addEventListener('button-press', handleButtonPress);
      element.addEventListener('button-release', handleButtonRelease);
    }
    if (def.sim.kind === 'pot' || def.sim.kind === 'switch' || def.sim.kind === 'joystick') {
      element.addEventListener('input', handleInput);
    }
    if (def.sim.kind === 'dip8') {
      element.addEventListener('switch-change', handleSwitchChange);
    }
    if (def.sim.kind === 'keypad') {
      element.addEventListener('button-press', handleKeyDown);
      element.addEventListener('button-release', handleKeyUp);
    }

    return () => {
      disposed = true;
      element.removeEventListener('pininfo-change', readPins);
      element.removeEventListener('button-press', handleButtonPress);
      element.removeEventListener('button-release', handleButtonRelease);
      element.removeEventListener('input', handleInput);
      element.removeEventListener('switch-change', handleSwitchChange);
      element.removeEventListener('button-press', handleKeyDown);
      element.removeEventListener('button-release', handleKeyUp);
      element.remove();
      elementRef.current = null;
    };
  }, [def, id]);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const kind = def.sim.kind;

    if (kind === 'led') {
      element.value = Boolean(led?.on);
      element.brightness = led?.brightness ?? 0;
      const color = ledColor(String(properties.color ?? 'red'));
      element.color = color.body;
      element.lightColor = color.glow;
    } else if (kind === 'rgb-led') {
      element.ledRed = rgb?.r ?? 0;
      element.ledGreen = rgb?.g ?? 0;
      element.ledBlue = rgb?.b ?? 0;
    } else if (kind === 'resistor') {
      element.value = String(properties.value ?? '220');
    } else if (kind === 'button') {
      element.pressed = pressed;
      element.label = String(properties.label ?? '');
    } else if (kind === 'switch') {
      element.value = Number(properties.position ?? 0);
    } else if (kind === 'dip8') {
      element.values = String(properties.values ?? '00000000')
        .padEnd(8, '0')
        .split('')
        .slice(0, 8)
        .map((value) => (value === '1' ? 1 : 0));
    } else if (kind === 'pot') {
      element.value = Number(properties.value ?? 0);
    } else if (kind === 'bar') {
      element.values = simState.bars[id] ?? [];
    } else if (kind === 'sevenseg') {
      element.values = simState.sevenSeg[id] ?? [0, 0, 0, 0, 0, 0, 0, 0];
      element.color = String(properties.color ?? 'red');
    } else if (kind === 'buzzer') {
      element.hasSignal = Boolean(buzzer?.active);
    } else if (kind === 'servo') {
      element.angle = simState.servos[id]?.angle ?? 90;
      element.horn = String(properties.horn ?? 'single');
    } else if (kind === 'lcd') {
      const lcd: LcdVisual | undefined = simState.lcds[id];
      if (lcd) {
        element.characters = lcd.characters;
        element.cursorX = lcd.cursorX;
        element.cursorY = lcd.cursorY;
        element.backlight = lcd.backlight;
        element.cursor = lcd.cursorVisible;
        element.blink = lcd.blinkVisible;
        if (!originalFontRef.current && element.font) {
          originalFontRef.current = element.font;
        }
        element.font =
          lcd.glyphs.length > 0
            ? patchedFont(originalFontRef.current ?? undefined, lcd.glyphs)
            : (originalFontRef.current ?? element.font);
      }
    } else if (kind === 'neopixel') {
      const pixels = simState.neopixels[id] ?? [];
      if (def.tag === 'wokwi-neopixel') {
        const first = pixels[0];
        element.r = first?.r ?? 0;
        element.g = first?.g ?? 0;
        element.b = first?.b ?? 0;
      } else if (def.tag === 'wokwi-led-ring' && element.setPixel) {
        const count = Math.min(def.sim.kind === 'neopixel' ? def.sim.pixels : 0, pixels.length);
        for (let index = 0; index < count; index++) {
          element.setPixel(index, pixels[index]);
        }
      } else if (def.tag === 'wokwi-neopixel-matrix' && element.setPixel) {
        const count = Math.min(def.sim.kind === 'neopixel' ? def.sim.pixels : 0, pixels.length);
        for (let index = 0; index < count; index++) {
          element.setPixel(Math.floor(index / 8), index % 8, pixels[index]);
        }
      }
    } else if (kind === 'joystick') {
      element.xValue = Number(properties.x ?? 0);
      element.yValue = Number(properties.y ?? 0);
      element.pressed = pressed;
    }
  }, [def, id, led, rgb, pressed, properties, simState, buzzer]);

  const startDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input, select, a')) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(isBoard ? { kind: 'board' } : { kind: 'part', id });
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
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const className = [
    'part',
    isBoard ? 'part-board' : '',
    def.tag ? 'part-wokwi' : 'part-module',
    selected ? 'selected' : '',
    led?.on ? 'is-lit' : '',
    relay ? 'is-energized' : '',
    motor ? 'is-spinning' : '',
    buzzer?.active ? 'is-sounding' : '',
    sensor?.active ? 'is-triggered' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={className}
      style={{ left: x, top: y }}
      data-part-id={id}
      data-part-type={type}
      data-state={led ? (led.on ? 'on' : 'off') : sensor ? (sensor.active ? 'active' : 'idle') : undefined}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(isBoard ? { kind: 'board' } : { kind: 'part', id });
      }}
    >
      <div className="part-head" onPointerDown={startDrag} title="Drag to move">
        <span className="part-grip" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="part-title">{def.label}</span>
        <span className="part-tag">{def.code ?? def.shortLabel}</span>
        {def.sim.kind === 'dht22' && (
          <span className="part-readout">
            {Number(properties.temperature ?? 24).toFixed(1)}°C ·{' '}
            {Math.round(Number(properties.humidity ?? 56))}%
          </span>
        )}
        {def.sim.kind === 'hc-sr04' && (
          <span className="part-readout">{Math.round(Number(properties.distance ?? 30))} cm</span>
        )}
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
            x
          </button>
        )}
      </div>
      {def.tag ? (
        <div className="part-body" ref={bodyRef} />
      ) : (
        <div
          className="part-body part-module-body"
          style={{ width: def.width ?? 138, height: def.height ?? 104 }}
          onPointerDown={startDrag}
        >
          <div
            className="module-pcb"
            style={{ ['--module-accent' as string]: def.accent ?? '#2f6f4e' }}
          >
            <div className="module-topline">
              <span className="module-code">{def.code ?? def.shortLabel}</span>
              <span className="module-led" data-on={sensor?.active || motor || relay || buzzer?.active ? 'true' : 'false'} />
            </div>
            <ModuleGraphic def={def} id={id} simState={simState} />
            <div className="module-foot">
              <span>{moduleSummary(def, simState, id)}</span>
              {def.fidelity === 'visual' && <span className="module-note">visual</span>}
            </div>
            {onPoke && (def.sim.kind === 'analog-sensor' || def.sim.kind === 'digital-sensor') && (
              <button
                type="button"
                className="module-poke"
                aria-label={`Test ${def.label}`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onPoke(id);
                }}
              >
                test
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
