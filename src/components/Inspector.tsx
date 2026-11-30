import type { Project } from '../model/types';
import type { Selection } from '../model/selection';
import { LED_COLORS, PART_DEFS, RESISTOR_VALUES } from '../model/parts';

interface InspectorProps {
  project: Project;
  selection: Selection;
  onUpdatePart: (id: string, key: string, value: string | number | boolean) => void;
  onDeletePart: (id: string) => void;
  onDeleteWire: (id: string) => void;
}

export function Inspector({
  project,
  selection,
  onUpdatePart,
  onDeletePart,
  onDeleteWire,
}: InspectorProps) {
  if (!selection) {
    return (
      <div className="inspector">
        <div className="panel-heading">Inspector</div>
        <p className="inspector-empty">
          Select a part or a wire to edit it. Drag a part by its title bar to move it.
        </p>
        <dl className="stats">
          <div>
            <dt>Parts</dt>
            <dd>{project.parts.length}</dd>
          </div>
          <div>
            <dt>Wires</dt>
            <dd>{project.wires.length}</dd>
          </div>
          <div>
            <dt>MCU</dt>
            <dd>ATmega328P</dd>
          </div>
        </dl>
      </div>
    );
  }

  if (selection.kind === 'board') {
    return (
      <div className="inspector">
        <div className="panel-heading">Inspector</div>
        <div className="inspector-title">Arduino Uno</div>
        <p className="inspector-empty">
          ATmega328P at 16 MHz, 32 KB flash, 2 KB SRAM. AVR firmware is compiled and
          executed locally in a Web Worker.
        </p>
        <dl className="stats">
          <div>
            <dt>Digital</dt>
            <dd>14</dd>
          </div>
          <div>
            <dt>Analog</dt>
            <dd>6</dd>
          </div>
          <div>
            <dt>UART</dt>
            <dd>D0 / D1</dd>
          </div>
        </dl>
      </div>
    );
  }

  if (selection.kind === 'wire') {
    const wire = project.wires.find((candidate) => candidate.id === selection.id);
    if (!wire) return <div className="inspector" />;
    return (
      <div className="inspector">
        <div className="panel-heading">Inspector</div>
        <div className="inspector-title">Wire</div>
        <p className="inspector-empty">
          {wire.from.part} · {wire.from.pin} → {wire.to.part} · {wire.to.pin}
        </p>
        <button
          type="button"
          className="button button-danger"
          data-testid="delete-wire"
          onClick={() => onDeleteWire(wire.id)}
        >
          Delete wire
        </button>
      </div>
    );
  }

  const part = project.parts.find((candidate) => candidate.id === selection.id);
  if (!part) return <div className="inspector" />;
  const def = PART_DEFS[part.type];

  return (
    <div className="inspector">
      <div className="panel-heading">Inspector</div>
      <div className="inspector-title">{def.label}</div>
      <p className="inspector-empty">{def.description}</p>

      {part.type === 'wokwi-led' && (
        <label className="field">
          <span>Colour</span>
          <select
            value={String(part.properties.color ?? 'red')}
            onChange={(event) => onUpdatePart(part.id, 'color', event.target.value)}
            data-testid="led-color"
          >
            {LED_COLORS.map((color) => (
              <option key={color} value={color}>
                {color}
              </option>
            ))}
          </select>
        </label>
      )}

      {part.type === 'wokwi-resistor' && (
        <label className="field">
          <span>Resistance (Ω)</span>
          <select
            value={String(part.properties.value ?? '220')}
            onChange={(event) => onUpdatePart(part.id, 'value', event.target.value)}
            data-testid="resistor-value"
          >
            {RESISTOR_VALUES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      )}

      {part.type === 'wokwi-pushbutton' && (
        <label className="field">
          <span>Label</span>
          <input
            type="text"
            maxLength={12}
            value={String(part.properties.label ?? '')}
            onChange={(event) => onUpdatePart(part.id, 'label', event.target.value)}
            placeholder="Optional"
          />
        </label>
      )}

      <dl className="stats">
        <div>
          <dt>Position</dt>
          <dd>
            {Math.round(part.x)}, {Math.round(part.y)}
          </dd>
        </div>
        <div>
          <dt>Pins</dt>
          <dd>{def.pins.length}</dd>
        </div>
      </dl>

      <button
        type="button"
        className="button button-danger"
        data-testid="delete-part"
        onClick={() => onDeletePart(part.id)}
      >
        Delete part
      </button>
    </div>
  );
}
