import type { PartType } from '../model/types';
import { PALETTE_ORDER, PART_DEFS } from '../model/parts';
import { EXAMPLES } from '../model/examples';
import type { Selection } from '../model/selection';

interface PaletteProps {
  onAdd: (type: PartType) => void;
  onSelect: (selection: Selection) => void;
  onExample: (id: string) => void;
}

export function Palette({ onAdd, onSelect, onExample }: PaletteProps) {
  return (
    <aside className="palette">
      <div className="panel-heading">Parts</div>
      <div className="palette-list">
        {PALETTE_ORDER.map((type) => {
          const def = PART_DEFS[type];
          const isBoard = type === 'arduino-uno';
          return (
            <button
              key={type}
              type="button"
              className="palette-item"
              draggable={!isBoard}
              data-testid={`palette-${type}`}
              onClick={() => (isBoard ? onSelect({ kind: 'board' }) : onAdd(type))}
              onDragStart={(event) => {
                if (isBoard) {
                  event.preventDefault();
                  return;
                }
                event.dataTransfer.setData('application/x-iotsim-part', type);
                event.dataTransfer.effectAllowed = 'copy';
              }}
            >
              <span className={`palette-icon icon-${type.replace('wokwi-', '')}`} aria-hidden="true" />
              <span className="palette-copy">
                <span className="palette-name">{def.shortLabel}</span>
                <span className="palette-desc">
                  {isBoard ? 'Board is already on the canvas' : def.description}
                </span>
              </span>
              {!isBoard && <span className="palette-plus">+</span>}
            </button>
          );
        })}
      </div>

      <div className="panel-heading panel-heading-spaced">Examples</div>
      <div className="example-list">
        {EXAMPLES.map((example) => (
          <button
            key={example.id}
            type="button"
            className="example-button"
            data-testid={`example-${example.id}`}
            onClick={() => onExample(example.id)}
          >
            <strong>{example.name}</strong>
            <span>{example.description}</span>
          </button>
        ))}
      </div>

      <div className="palette-tip">
        <strong>Wire it up</strong>
        <p>Click one pin, then another. Wires snap to every pin on the board and parts.</p>
      </div>
    </aside>
  );
}
