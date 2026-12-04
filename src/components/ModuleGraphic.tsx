import type { PartDefinition } from '../model/parts';
import type { SimState } from '../simulation/messages';

/**
 * The face of a module that has no Wokwi element of its own: a small PCB
 * with a code, a status lamp, a graphic and a summary line.
 *
 * This lives outside `PartView` so the parts gallery can show exactly the
 * same face as the bench does.
 */
export function ModuleGraphic({
  def,
  id,
  simState,
}: {
  def: PartDefinition;
  id: string;
  simState: SimState;
}) {
  const kind = def.sim.kind;
  const sensor = simState.sensors[id];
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
      <div
        className="speaker-face"
        data-on={simState.buzzers[id]?.active ? 'true' : 'false'}
        aria-hidden="true"
      >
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
        <span
          className="module-meter-fill"
          style={{ width: `${Math.max(3, Math.min(100, value))}%` }}
        />
        <span className="module-meter-label">{label}</span>
      </div>
    );
  }

  if (kind === 'digital-sensor') {
    return (
      <div
        className="module-switch-state"
        data-on={sensor?.active ? 'true' : 'false'}
        aria-hidden="true"
      >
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
        <span>{def.sim.kind === 'lcd' ? `${def.sim.cols}x${def.sim.rows}` : '1602'}</span>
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

/** The one-line status printed at the bottom of a module card. */
export function moduleSummary(def: PartDefinition, simState: SimState, id: string): string {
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
