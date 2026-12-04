import { useMemo, useState } from 'react';
import {
  PART_CATEGORIES,
  PART_COUNT,
  PART_DEFS,
  getPartDef,
  type PartCategory,
  type PartDefinition,
} from '../model/parts';
import type { PartType } from '../model/types';
import { samplesForPart } from '../model/samples';
import { PartPreview } from './PartPreview';

interface PartsGalleryProps {
  onBack: () => void;
  onAddPart: (type: PartType) => void;
  onSeeSamples: (partType: string) => void;
}

function matches(def: PartDefinition, query: string): boolean {
  if (!query) return true;
  const haystack = [def.label, def.shortLabel, def.description, def.type, def.category, ...def.keywords]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

export function FidelityBadge({ fidelity }: { fidelity: PartDefinition['fidelity'] }) {
  if (fidelity === 'visual') {
    return (
      <span className="fidelity-dot visual" title="Visual model only">
        V
      </span>
    );
  }
  if (fidelity === 'model') {
    return (
      <span className="fidelity-dot model" title="Behavioural model">
        M
      </span>
    );
  }
  return (
    <span className="fidelity-dot live" title="Simulated">
      S
    </span>
  );
}

export function PartsGallery({ onBack, onAddPart, onSeeSamples }: PartsGalleryProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<PartCategory | 'all'>('all');
  const [selected, setSelected] = useState<string | null>(null);

  const visible = useMemo(() => {
    const order = new Map(PART_CATEGORIES.map((entry, index) => [entry.id, index]));
    const all = Object.values(PART_DEFS).sort(
      (a, b) => (order.get(a.category) ?? 99) - (order.get(b.category) ?? 99),
    );
    return all.filter(
      (def) => (category === 'all' || def.category === category) && matches(def, query),
    );
  }, [category, query]);

  const detail = selected ? getPartDef(selected) : null;
  const detailSamples = detail ? samplesForPart(detail.type) : [];

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-copy">
          <p className="page-kicker">
            <span className="kicker-line" />
            Catalogue · {PART_COUNT} parts
          </p>
          <h1 className="page-title">Every part on the bench</h1>
          <p className="page-lede">
            The whole drawer, drawn at rest. Each card shows the same element the bench
            renders, so what you see here is what you wire up.
          </p>
        </div>
        <button type="button" className="button button-quiet page-back" onClick={onBack}>
          &larr; Back to the bench
        </button>
      </div>

      <div className="page-tools">
        <label className="searchbox">
          <span className="searchbox-icon" aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="Search 106 parts, pins and sensors"
            aria-label="Search the catalogue"
            data-testid="gallery-search"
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
        <div className="page-chips" role="tablist" aria-label="Part categories">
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
              title={definition.blurb}
              onClick={() => setCategory(definition.id)}
            >
              {definition.label}
            </button>
          ))}
        </div>
        <span className="page-count" data-testid="gallery-count">
          {visible.length} shown
        </span>
      </div>

      <div className="gallery-split">
        <div className="gallery-grid" data-testid="gallery-grid">
          {visible.map((def, index) => (
            <article
              key={def.type}
              className={selected === def.type ? 'part-card selected' : 'part-card'}
              style={{ animationDelay: `${Math.min(index, 14) * 22}ms` }}
              data-testid={`part-card-${def.type}`}
              onClick={() => setSelected(def.type)}
            >
              <div className="part-card-stage">
                <PartPreview def={def} />
              </div>
              <div className="part-card-body">
                <h3 className="part-card-title">
                  <button type="button" onClick={() => setSelected(def.type)}>
                    {def.label}
                  </button>
                </h3>
                <p className="part-card-desc">{def.description}</p>
                <div className="part-card-meta">
                  <FidelityBadge fidelity={def.fidelity} />
                  <span className="part-card-pins">
                    {def.pins.length === 0 ? 'no pins' : `${def.pins.length} pins`}
                  </span>
                  <span className="part-card-cat">
                    {PART_CATEGORIES.find((entry) => entry.id === def.category)?.label}
                  </span>
                </div>
              </div>
            </article>
          ))}

          {visible.length === 0 && (
            <div className="palette-empty gallery-empty">
              <strong>No parts match.</strong>
              <p>
                Try &ldquo;led&rdquo;, &ldquo;temperature&rdquo;, &ldquo;i2c&rdquo; or{' '}
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setCategory('all');
                  }}
                >
                  clear the filters
                </button>
                .
              </p>
            </div>
          )}
        </div>

        <aside className="gallery-detail" aria-label="Part detail">
          {detail ? (
            <div className="part-detail" data-testid="part-detail">
              <div className="part-detail-stage">
                <PartPreview def={detail} />
              </div>
              <div className="part-detail-copy">
                <p className="page-kicker">
                  <span className="kicker-line" />
                  {PART_CATEGORIES.find((entry) => entry.id === detail.category)?.label}
                </p>
                <h2>{detail.label}</h2>
                <p className="part-detail-desc">{detail.description}</p>
                <div className="part-detail-badges">
                  <FidelityBadge fidelity={detail.fidelity} />
                  <span className="tag-chip">
                    {detail.fidelity === 'simulated'
                      ? 'Simulated'
                      : detail.fidelity === 'model'
                        ? 'Behavioural model'
                        : 'Visual model'}
                  </span>
                  <span className="tag-chip">{detail.code ?? detail.shortLabel}</span>
                </div>

                <div className="part-detail-block">
                  <h4>Pins</h4>
                  {detail.pins.length ? (
                    <div className="pin-list">
                      {detail.pins.map((pin) => (
                        <span key={pin} className="pin-tag">
                          {pin}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="part-detail-note">This part declares no wiring pins.</p>
                  )}
                </div>

                {detail.properties.length > 0 && (
                  <div className="part-detail-block">
                    <h4>Inspector controls</h4>
                    <ul className="prop-list">
                      {detail.properties.map((property) => (
                        <li key={property.key}>
                          <span>{property.label}</span>
                          <code>
                            {(() => {
                              const value = detail.defaults[property.key];
                              return value === undefined ? '—' : String(value);
                            })()}
                          </code>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {detail.note && (
                  <div className="part-detail-block">
                    <h4>Model status</h4>
                    <p className="part-detail-note">{detail.note}</p>
                  </div>
                )}

                <div className="part-detail-actions">
                  <button
                    type="button"
                    className="button button-run"
                    onClick={(event) => {
                      event.stopPropagation();
                      onAddPart(detail.type as PartType);
                    }}
                  >
                    Add to bench
                  </button>
                  <button
                    type="button"
                    className="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onSeeSamples(detail.type);
                    }}
                  >
                    {detailSamples.length} sample{detailSamples.length === 1 ? '' : 's'} &rarr;
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="part-detail part-detail-empty">
              <span className="detail-glyph" aria-hidden="true">
                {category === 'all' ? 'ALL' : category.slice(0, 3).toUpperCase()}
              </span>
              <h2>Pick a part</h2>
              <p>
                Choose any card to read its pins, its model status and the sample sketches
                built around it.
              </p>
              <p className="part-detail-note">
                S = simulated in the AVR core · M = behavioural model · V = visual only
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
