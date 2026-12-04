import { useMemo, useState } from 'react';
import type { PartType } from '../model/types';
import {
  PART_CATEGORIES,
  PART_COUNT,
  PART_DEFS,
  partsInCategory,
  type PartCategory,
  type PartDefinition,
} from '../model/parts';
import { EXAMPLES } from '../model/examples';
import type { Selection } from '../model/selection';

interface PaletteProps {
  onAdd: (type: PartType) => void;
  onSelect: (selection: Selection) => void;
  onExample: (id: string) => void;
  onBrowseParts: () => void;
  onBrowseSamples: () => void;
}

function matches(def: PartDefinition, query: string): boolean {
  if (!query) return true;
  const haystack = [
    def.label,
    def.shortLabel,
    def.description,
    def.type,
    def.category,
    ...def.keywords,
  ]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

const CATEGORY_GLYPH: Record<PartCategory, string> = {
  boards: 'MCU',
  basics: 'P',
  inputs: 'IN',
  outputs: 'OUT',
  displays: 'LCD',
  sensors: 'SNS',
  motion: 'M',
  connectivity: 'LINK',
  power: 'PWR',
};

export function Palette({ onAdd, onSelect, onExample, onBrowseParts, onBrowseSamples }: PaletteProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<PartCategory | 'all'>('all');
  const [examplesOpen, setExamplesOpen] = useState(false);

  const groups = useMemo(() => {
    return PART_CATEGORIES.map((definition) => ({
      ...definition,
      parts: partsInCategory(definition.id).filter(
        (part) =>
          (category === 'all' || part.category === category) && matches(part, query),
      ),
    })).filter((group) => group.parts.length > 0);
  }, [category, query]);

  const resultCount = groups.reduce((total, group) => total + group.parts.length, 0);
  const boardVisible = matches(PART_DEFS['arduino-uno'], query) && category === 'all';

  return (
    <aside className="palette" aria-label="Parts drawer">
      <div className="palette-head">
        <div className="palette-kicker">
          <span className="kicker-line" />
          Parts drawer
          <span className="palette-count">{PART_COUNT}</span>
        </div>
        <label className="searchbox">
          <span className="searchbox-icon" aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="Search parts, pins, sensors"
            aria-label="Search parts"
            data-testid="palette-search"
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button
              type="button"
              className="searchbox-clear"
              aria-label="Clear search"
              onClick={() => setQuery('')}
            >
              x
            </button>
          )}
        </label>
      </div>

      <div className="palette-filters" role="tablist" aria-label="Part categories">
        <button
          type="button"
          role="tab"
          aria-selected={category === 'all'}
          className={category === 'all' ? 'filter-chip active' : 'filter-chip'}
          onClick={() => setCategory('all')}
        >
          All
        </button>
        {PART_CATEGORIES.map((definition) => (
          <button
            key={definition.id}
            type="button"
            role="tab"
            aria-selected={category === definition.id}
            className={category === definition.id ? 'filter-chip active' : 'filter-chip'}
            onClick={() => setCategory(definition.id)}
            title={definition.blurb}
          >
            {definition.label}
          </button>
        ))}
      </div>

      <div className="palette-scroll">
        <div className="palette-browse">
          <button
            type="button"
            className="browse-card"
            data-testid="view-all-parts"
            onClick={onBrowseParts}
          >
            <span className="browse-stamp" aria-hidden="true">
              ALL
            </span>
            <span className="palette-copy">
              <span className="palette-name">View all parts</span>
              <span className="palette-desc">
                {PART_COUNT} parts drawn at rest, with pins and model status.
              </span>
            </span>
            <span className="palette-arrow" aria-hidden="true">
              &rarr;
            </span>
          </button>
          <button
            type="button"
            className="browse-card"
            data-testid="view-samples"
            onClick={onBrowseSamples}
          >
            <span className="browse-stamp browse-stamp-alt" aria-hidden="true">
              SKT
            </span>
            <span className="palette-copy">
              <span className="palette-name">Sample projects</span>
              <span className="palette-desc">
                Complete benches with sketches that compile and fit.
              </span>
            </span>
            <span className="palette-arrow" aria-hidden="true">
              &rarr;
            </span>
          </button>
        </div>

        {boardVisible && (
          <section className="palette-group">
            <h2 className="palette-group-title">On the bench</h2>
            <button
              type="button"
              className="palette-item palette-board"
              data-testid="palette-arduino-uno"
              onClick={() => onSelect({ kind: 'board' })}
            >
              <span className="part-chip chip-board">UNO</span>
              <span className="palette-copy">
                <span className="palette-name">Arduino Uno</span>
                <span className="palette-desc">Already placed. Select to inspect the board.</span>
              </span>
              <span className="palette-arrow" aria-hidden="true">
                &rarr;
              </span>
            </button>
          </section>
        )}

        {groups.map((group) => (
          <section className="palette-group" key={group.id}>
            <h2 className="palette-group-title">
              <span>{group.label}</span>
              <span className="palette-group-blurb">{group.blurb}</span>
            </h2>
            <div className="palette-items">
              {group.parts.map((def, index) => (
                <button
                  key={def.type}
                  type="button"
                  className="palette-item"
                  draggable
                  data-testid={`palette-${def.type}`}
                  title={def.note ?? def.description}
                  style={{ animationDelay: `${Math.min(index, 10) * 18}ms` }}
                  onClick={() => onAdd(def.type)}
                  onDragStart={(event) => {
                    event.dataTransfer.setData('application/x-iotsim-part', def.type);
                    event.dataTransfer.effectAllowed = 'copy';
                  }}
                >
                  <span
                    className="part-chip"
                    style={{ ['--chip' as string]: def.accent ?? '#8a5a2b' }}
                    aria-hidden="true"
                  >
                    {def.shortLabel}
                  </span>
                  <span className="palette-copy">
                    <span className="palette-name">{def.label}</span>
                    <span className="palette-desc">{def.description}</span>
                  </span>
                  <span className="palette-meta">
                    {def.fidelity === 'visual' ? (
                      <span className="fidelity-dot" title="Visual model only">
                        V
                      </span>
                    ) : (
                      <span className="fidelity-dot live" title="Simulated">
                        S
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}

        {resultCount === 0 && !boardVisible && (
          <div className="palette-empty">
            <strong>No parts match.</strong>
            <p>
              Try &ldquo;led&rdquo;, &ldquo;temperature&rdquo;, &ldquo;i2c&rdquo; or{' '}
              <button type="button" onClick={() => setQuery('')}>
                clear the search
              </button>
              .
            </p>
          </div>
        )}

        <section className="palette-group palette-examples">
          <button
            type="button"
            className="drawer-toggle"
            aria-expanded={examplesOpen}
            onClick={() => setExamplesOpen((open) => !open)}
          >
            <span>Starter circuits</span>
            <span aria-hidden="true">{examplesOpen ? '-' : '+'}</span>
          </button>
          {examplesOpen && (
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
          )}
        </section>

        <div className="palette-tip">
          <span className="tip-stamp">{CATEGORY_GLYPH[category === 'all' ? 'basics' : category]}</span>
          <div>
            <strong>Wire it up</strong>
            <p>Click a pin, then a second pin. Drop parts anywhere on the bench.</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
