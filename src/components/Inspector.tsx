import type { Project, PropertyValue } from '../model/types';
import type { Selection } from '../model/selection';
import type { SimState } from '../simulation/messages';
import { PART_DEFS, type PropertyDef } from '../model/parts';
import type { WiringIssue } from '../model/wiring';

interface InspectorProps {
  project: Project;
  selection: Selection;
  simState: SimState;
  issues: WiringIssue[];
  onUpdatePart: (id: string, key: string, value: PropertyValue) => void;
  onDeletePart: (id: string) => void;
  onDeleteWire: (id: string) => void;
}

function propertyValue(
  properties: Record<string, PropertyValue>,
  definition: PropertyDef,
): PropertyValue {
  const value = properties[definition.key];
  if (value !== undefined) return value;
  if (definition.control === 'toggle') return false;
  if (definition.control === 'range') return definition.min ?? 0;
  if (definition.control === 'select') return definition.options?.[0]?.value ?? '';
  return '';
}

function PropertyControl({
  definition,
  value,
  onChange,
}: {
  definition: PropertyDef;
  value: PropertyValue;
  onChange: (value: PropertyValue) => void;
}) {
  if (definition.control === 'select') {
    return (
      <select
        value={String(value)}
        aria-label={definition.label}
        onChange={(event) => onChange(event.target.value)}
      >
        {(definition.options ?? []).map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }

  if (definition.control === 'toggle') {
    return (
      <button
        type="button"
        className="toggle"
        role="switch"
        aria-checked={Boolean(value)}
        aria-label={definition.label}
        onClick={() => onChange(!Boolean(value))}
      >
        <span className="toggle-knob" />
        <span className="toggle-text">{value ? 'On' : 'Off'}</span>
      </button>
    );
  }

  if (definition.control === 'range') {
    const numeric = Number(value);
    return (
      <span className="range-control">
        <input
          type="range"
          min={definition.min ?? 0}
          max={definition.max ?? 100}
          step={definition.step ?? 1}
          value={Number.isFinite(numeric) ? numeric : definition.min ?? 0}
          aria-label={definition.label}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <output>
          {Number.isFinite(numeric) ? numeric : 0}
          {definition.unit ?? ''}
        </output>
      </span>
    );
  }

  return (
    <input
      type="text"
      maxLength={32}
      value={String(value)}
      aria-label={definition.label}
      onChange={(event) => onChange(event.target.value)}
      placeholder={definition.hint ?? 'Optional'}
    />
  );
}

function LiveReadout({ id, simState }: { id: string; simState: SimState }) {
  const led = simState.leds[id];
  const sensor = simState.sensors[id];
  const servo = simState.servos[id];
  const buzzer = simState.buzzers[id];
  const lcd = simState.lcds[id];
  const relay = simState.relays[id];
  const motor = simState.motors[id];
  const bar = simState.bars[id];
  const segments = simState.sevenSeg[id];

  const rows: { label: string; value: string }[] = [];
  if (led) {
    rows.push({ label: 'Light', value: led.on ? `${Math.round(led.brightness * 100)}%` : 'dark' });
  }
  if (sensor) {
    rows.push({
      label: sensor.active ? 'Triggered' : 'Reading',
      value:
        typeof sensor.value === 'number' ? `${Math.round(sensor.value * 10) / 10}` : String(sensor.value),
    });
  }
  if (servo) rows.push({ label: 'Horn', value: `${Math.round(servo.angle)} deg` });
  if (buzzer) {
    rows.push({
      label: 'Tone',
      value: buzzer.active ? `${buzzer.frequency} Hz` : 'quiet',
    });
  }
  if (bar) rows.push({ label: 'Channels', value: bar.map((value) => (value ? '#' : '.')).join('') });
  if (segments) rows.push({ label: 'Segments', value: segments.join('') });
  if (relay !== undefined) rows.push({ label: 'Contacts', value: relay ? 'switched' : 'resting' });
  if (motor !== undefined) rows.push({ label: 'Shaft', value: motor ? 'spinning' : 'stopped' });
  if (lcd) rows.push({ label: 'Display', value: lcd.text.replace(/\n/g, ' / ') || '(blank)' });

  if (rows.length === 0) return null;
  return (
    <div className="readout">
      <div className="readout-title">
        <span className="live-dot" />
        Live
      </div>
      {rows.map((row) => (
        <div className="readout-row" key={row.label}>
          <span>{row.label}</span>
          <strong>{row.value}</strong>
        </div>
      ))}
    </div>
  );
}

function WiringChecks({ issues }: { issues: WiringIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <div className="wiring-checks" data-testid="wiring-checks">
      <div className="wiring-checks-title">Wiring checks</div>
      <ul>
        {issues.slice(0, 6).map((issue) => (
          <li key={issue.id} data-severity={issue.severity}>
            <span className="wiring-dot" aria-hidden="true" />
            <span>{issue.message}</span>
          </li>
        ))}
      </ul>
      {issues.length > 6 && <small>+{issues.length - 6} more</small>}
    </div>
  );
}

export function Inspector({
  project,
  selection,
  simState,
  issues,
  onUpdatePart,
  onDeletePart,
  onDeleteWire,
}: InspectorProps) {
  if (!selection) {
    const categories = new Set(project.parts.map((part) => PART_DEFS[part.type]?.category));
    return (
      <div className="inspector">
        <div className="inspector-head">
          <div className="panel-heading">Bench notes</div>
          <p>
            Pick a part to see its pins and settings. Drag the paper tab above a part to move it.
          </p>
        </div>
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
            <dt>Kinds</dt>
            <dd>{categories.size}</dd>
          </div>
          <div>
            <dt>MCU</dt>
            <dd>ATmega328P</dd>
          </div>
        </dl>
        <WiringChecks issues={issues} />
        <div className="bench-note">
          <span className="bench-note-stamp">LOCAL</span>
          <p>
            Everything compiles and runs in this tab. No account, no server, no board in the post.
          </p>
        </div>
      </div>
    );
  }

  if (selection.kind === 'board') {
    return (
      <div className="inspector">
        <div className="inspector-head">
          <div className="panel-heading">Bench notes</div>
          <div className="inspector-title">Arduino Uno</div>
          <p>
            ATmega328P at 16 MHz. 32 KB flash, 2 KB SRAM. Real AVR machine code runs in a Web
            Worker.
          </p>
        </div>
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
          <div>
            <dt>Flash</dt>
            <dd>32 KB</dd>
          </div>
        </dl>
        <div className="bench-note">
          <span className="bench-note-stamp">AVR</span>
          <p>Pin 13 has a small on-board LED. The yellow lamp in the header mirrors it.</p>
        </div>
      </div>
    );
  }

  if (selection.kind === 'wire') {
    const wire = project.wires.find((candidate) => candidate.id === selection.id);
    if (!wire) return <div className="inspector" />;
    const label = (partId: string, pin: string) => {
      if (partId === project.board.id) return `Uno ${pin}`;
      const part = project.parts.find((candidate) => candidate.id === partId);
      return `${part ? PART_DEFS[part.type].label : partId} ${pin}`;
    };
    return (
      <div className="inspector">
        <div className="inspector-head">
          <div className="panel-heading">Bench notes</div>
          <div className="inspector-title">Wire</div>
          <p>
            {label(wire.from.part, wire.from.pin)} <span className="wire-arrow">&rarr;</span>{' '}
            {label(wire.to.part, wire.to.pin)}
          </p>
        </div>
        <button
          type="button"
          className="button button-danger"
          data-testid="delete-wire"
          onClick={() => onDeleteWire(wire.id)}
        >
          Cut this wire
        </button>
      </div>
    );
  }

  const part = project.parts.find((candidate) => candidate.id === selection.id);
  if (!part) return <div className="inspector" />;
  const def = PART_DEFS[part.type];

  return (
    <div className="inspector">
      <div className="inspector-head">
        <div className="panel-heading">Bench notes</div>
        <div className="inspector-title">
          {def.label}
          <span className={def.fidelity === 'visual' ? 'badge badge-visual' : 'badge badge-sim'}>
            {def.fidelity === 'visual' ? 'visual only' : def.fidelity === 'model' ? 'partial' : 'simulated'}
          </span>
        </div>
        <p>{def.description}</p>
      </div>

      {def.properties.length > 0 && (
        <div className="property-list">
          {def.properties.map((property) => (
            <label className="field" key={property.key}>
              <span className="field-label">
                {property.label}
                {property.hint && <small>{property.hint}</small>}
              </span>
              <PropertyControl
                definition={property}
                value={propertyValue(part.properties, property)}
                onChange={(value) => onUpdatePart(part.id, property.key, value)}
              />
            </label>
          ))}
        </div>
      )}

      <LiveReadout id={part.id} simState={simState} />

      <WiringChecks issues={issues.filter((issue) => issue.partId === part.id)} />

      {def.note && <p className="inspector-note">{def.note}</p>}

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

      <div className="pin-manifest">
        <div className="pin-manifest-title">Pin map</div>
        <div className="pin-manifest-list">
          {def.pins.map((pin) => (
            <span key={pin}>{pin}</span>
          ))}
        </div>
      </div>

      <button
        type="button"
        className="button button-danger"
        data-testid="delete-part"
        onClick={() => onDeletePart(part.id)}
      >
        Remove from bench
      </button>
    </div>
  );
}
