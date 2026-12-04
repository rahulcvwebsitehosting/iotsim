import { useEffect, useRef } from 'react';
import type { PartDefinition } from '../model/parts';
import { EMPTY_SIM_STATE, type SimState } from '../simulation/messages';
import { ModuleGraphic, moduleSummary } from './ModuleGraphic';

/** The slice of the Wokwi element API the gallery pokes at. */
type PreviewElement = HTMLElement & {
  value?: boolean | string | number | number[];
  brightness?: number;
  color?: string;
  lightColor?: string | null;
  label?: string;
  angle?: number;
  horn?: string;
  hasSignal?: boolean;
  characters?: number[] | Uint8Array;
  backlight?: boolean;
  values?: number[] | string;
  ledRed?: number;
  ledGreen?: number;
  ledBlue?: number;
  r?: number;
  g?: number;
  b?: number;
  xValue?: number;
  yValue?: number;
  imageData?: ImageData;
  redraw?: () => void;
  canvas?: HTMLCanvasElement | null;
  setPixel?: (first: number, second: unknown, third?: unknown) => void;
};

export interface PartPreviewProps {
  def: PartDefinition;
  /** Property overrides; the definition's defaults fill the rest in. */
  properties?: Record<string, unknown>;
  /** Live simulation state, so a preview can mirror a running bench part. */
  simState?: SimState;
  className?: string;
}

/** Small parts blow up to fill the card, huge parts shrink to fit it. */
const MAX_SCALE = 3.2;

const LCD_LINES: Record<string, readonly string[]> = {
  'wokwi-lcd1602': ['IOTSim bench', 'ready @ 16 MHz'],
  'wokwi-lcd2004': ['IOTSim workbench', 'HD44780 · 4 lines', '', 'compiled locally'],
};

function fit(host: HTMLElement, element: HTMLElement): void {
  const box = host.getBoundingClientRect();
  if (box.width < 4 || box.height < 4) return;
  element.style.position = 'absolute';
  element.style.transform = 'none';
  element.style.left = '0px';
  element.style.top = '0px';
  const natural = element.getBoundingClientRect();
  if (natural.width < 1 || natural.height < 1) return;
  const scale = Math.min(box.width / natural.width, box.height / natural.height, MAX_SCALE);
  const width = natural.width * scale;
  const height = natural.height * scale;
  element.style.transformOrigin = 'top left';
  element.style.transform = `scale(${scale})`;
  element.style.left = `${Math.max(0, (box.width - width) / 2)}px`;
  element.style.top = `${Math.max(0, (box.height - height) / 2)}px`;
}

function lcdCharacters(lines: readonly string[], columns: number, rows: number): Uint8Array {
  const text: string[] = [];
  for (let row = 0; row < rows; row++) {
    text.push((lines[row] ?? '').slice(0, columns).padEnd(columns, ' '));
  }
  return Uint8Array.from(text.join('').split('').map((char) => char.charCodeAt(0)));
}

/**
 * Give the bare element something worth looking at: a filled character
 * display, a drawn OLED frame, a painted TFT panel. Without this the
 * screens in the catalogue would all read as blank rectangles.
 */
function decorate(element: PreviewElement, tag: string): () => void {
  const lines = LCD_LINES[tag];
  if (lines) {
    const columns = tag === 'wokwi-lcd2004' ? 20 : 16;
    const rows = tag === 'wokwi-lcd2004' ? 4 : 2;
    element.backlight = true;
    element.characters = lcdCharacters(lines, columns, rows);
    return () => {};
  }

  if (tag === 'wokwi-ssd1306') {
    const image = element.imageData;
    if (image) {
      const { width, height, data } = image;
      const lit = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const offset = (y * width + x) * 4;
        data[offset] = 0xa8;
        data[offset + 1] = 0xdc;
        data[offset + 2] = 0xff;
        data[offset + 3] = 0xff;
      };
      for (let x = 0; x < width; x++) {
        lit(x, 0);
        lit(x, height - 1);
      }
      for (let y = 0; y < height; y++) {
        lit(0, y);
        lit(width - 1, y);
      }
      for (let x = 2; x < width - 2; x++) {
        const wave = Math.sin(x / 6.5) * (height / 5) * Math.sin(x / 47 + 0.6);
        const y = Math.round(height / 2 + wave);
        lit(x, y);
        lit(x, y + 1);
      }
      for (let bar = 0; bar < 8; bar++) {
        const barHeight = 5 + ((bar * 11) % 20);
        for (let x = 7 + bar * 15; x < 15 + bar * 15; x++) {
          for (let y = height - 3 - barHeight; y < height - 3; y++) lit(x, y);
        }
      }
      element.redraw?.();
    }
    return () => {};
  }

  if (tag === 'wokwi-ili9341') {
    const paint = (): boolean => {
      const canvas = element.canvas;
      const context = canvas?.getContext('2d');
      if (!canvas || !context) return false;
      const { width, height } = canvas;
      context.fillStyle = '#0d1b2a';
      context.fillRect(0, 0, width, height);
      context.strokeStyle = 'rgba(120, 170, 210, 0.35)';
      context.lineWidth = 1;
      for (let x = 0; x <= width; x += 24) {
        context.beginPath();
        context.moveTo(x + 0.5, 0);
        context.lineTo(x + 0.5, height);
        context.stroke();
      }
      for (let y = 0; y <= height; y += 24) {
        context.beginPath();
        context.moveTo(0, y + 0.5);
        context.lineTo(width, y + 0.5);
        context.stroke();
      }
      context.fillStyle = '#c7472f';
      context.fillRect(16, 18, width - 32, 46);
      context.fillStyle = '#f6efe1';
      context.font = 'bold 26px system-ui, sans-serif';
      context.textAlign = 'center';
      context.fillText('IOTSim', width / 2, 52);
      context.fillStyle = '#2f5e4e';
      context.fillRect(16, height - 74, width - 32, 54);
      context.fillStyle = '#f6efe1';
      context.font = '15px system-ui, sans-serif';
      context.fillText('240 x 320', width / 2, height - 42);
      context.font = '13px system-ui, sans-serif';
      context.fillText('SPI colour panel', width / 2, height - 22);
      return true;
    };
    if (!paint()) {
      const onReady = () => paint();
      element.addEventListener('canvas-ready', onReady);
      const timer = window.setTimeout(() => element.removeEventListener('canvas-ready', onReady), 1500);
      return () => {
        window.clearTimeout(timer);
        element.removeEventListener('canvas-ready', onReady);
      };
    }
    return () => {};
  }

  return () => {};
}

/** The face of a part that has no Wokwi element of its own. */
function ModulePreview({ def, simState }: { def: PartDefinition; simState: SimState }) {
  const id = `preview:${def.type}`;
  return (
    <div
      className="module-pcb part-preview-module"
      style={{ ['--module-accent' as string]: def.accent ?? '#2f6f4e' }}
    >
      <div className="module-topline">
        <span className="module-code">{def.code ?? def.shortLabel}</span>
        <span className="module-led" data-on="false" />
      </div>
      <ModuleGraphic def={def} id={id} simState={simState} />
      <div className="module-foot">
        <span>{moduleSummary(def, simState, id)}</span>
        {def.fidelity === 'visual' && <span className="module-note">visual</span>}
      </div>
    </div>
  );
}

/**
 * A still, self-contained picture of one catalogue part. Parts with a Wokwi
 * element get the real element, scaled to fit; the rest get the same PCB
 * card the bench draws, so a part looks identical in both places.
 */
export function PartPreview({ def, properties, simState, className }: PartPreviewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const overridesKey = JSON.stringify(properties ?? {});

  useEffect(() => {
    const host = hostRef.current;
    const tag = def.tag;
    if (!host || !tag) return;

    let disposed = false;
    let undo: () => void = () => {};
    let observer: ResizeObserver | null = null;

    const mount = async () => {
      const timeout = new Promise<'timeout'>((resolve) =>
        window.setTimeout(() => resolve('timeout'), 4000),
      );
      const registered = await Promise.race([customElements.whenDefined(tag), timeout]);
      if (disposed) return;
      if (registered === 'timeout' && !customElements.get(tag)) {
        host.dataset.unavailable = 'true';
        return;
      }

      const element = document.createElement(tag) as PreviewElement;
      element.style.display = 'block';
      const merged: Record<string, unknown> = { ...def.defaults };
      try {
        Object.assign(merged, JSON.parse(overridesKey) as Record<string, unknown>);
      } catch {
        // A malformed override bag simply falls back to the defaults.
      }
      for (const [key, value] of Object.entries(merged)) {
        try {
          (element as unknown as Record<string, unknown>)[key] = value;
        } catch {
          // Read-only properties are skipped rather than crashing the gallery.
        }
      }
      try {
        undo = decorate(element, tag);
      } catch {
        undo = () => {};
      }

      host.replaceChildren(element);
      host.dataset.unavailable = 'false';

      const refit = () => fit(host, element);
      refit();
      requestAnimationFrame(refit);
      observer = new ResizeObserver(refit);
      observer.observe(host);
    };

    void mount();

    return () => {
      disposed = true;
      observer?.disconnect();
      undo();
      host.replaceChildren();
    };
  }, [def, overridesKey]);

  if (!def.tag) {
    return (
      <div className={`part-preview part-preview-module-box ${className ?? ''}`.trim()}>
        <ModulePreview def={def} simState={simState ?? EMPTY_SIM_STATE} />
      </div>
    );
  }

  return (
    <div className={`part-preview ${className ?? ''}`.trim()} data-part-type={def.type}>
      <div className="part-preview-host" ref={hostRef} aria-hidden="true" />
    </div>
  );
}
