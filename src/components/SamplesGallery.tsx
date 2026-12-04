import { useMemo, useState } from 'react';
import { PART_CATEGORIES, PART_DEFS, type PartCategory } from '../model/parts';
import type { Project } from '../model/types';
import { SAMPLES, type Sample, type SampleLevel } from '../model/samples';
import { FidelityBadge } from './PartsGallery';

interface SamplesGalleryProps {
  /** Part type the gallery is narrowed to, or null for the whole catalogue. */
  partFilter: string | null;
  onPartFilter: (partType: string | null) => void;
  onLoad: (sample: Sample) => void;
  onBack: () => void;
}

const LEVEL_LABEL: Record<SampleLevel, string> = {
  starter: 'Starter',
  everyday: 'Everyday',
  advanced: 'Advanced',
};

/**
 * `create()` builds a whole project, so the cards would rebuild them on every
 * keystroke in the search box. Build each one once.
 */
const projectCache = new WeakMap<Sample, Project>();
function projectOf(sample: Sample): Project {
  const cached = projectCache.get(sample);
  if (cached) return cached;
  const project = sample.create();
  projectCache.set(sample, project);
  return project;
}

function matches(sample: Sample, query: string): boolean {
  if (!query) return true;
  const haystack = [sample.name, sample.description, sample.partLabel, ...sample.tags]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

export function SamplesGallery({
  partFilter,
  onPartFilter,
  onLoad,
  onBack,
}: SamplesGalleryProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<PartCategory | 'all'>('all');
  const [expanded, setExpanded] = useState<string | null>(null);

  const partOptions = useMemo(() => {
    const types = new Set(SAMPLES.map((sample) => sample.partType));
    return [...types]
      .map((type) => ({ type, label: PART_DEFS[type]?.label ?? type }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, []);

  const visible = useMemo(
    () =>
      SAMPLES.filter(
        (sample) =>
          (partFilter === null || sample.partType === partFilter) &&
          (category === 'all' || sample.category === category) &&
          matches(sample, query),
      ),
    [partFilter, category, query],
  );

  const filteredPart = partFilter ? PART_DEFS[partFilter] : null;

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head-copy">
          <p className="page-kicker">
            <span className="kicker-line" />
            Sketchbook · {SAMPLES.length} projects
          </p>
          <h1 className="page-title">
            {filteredPart ? `Samples for the ${filteredPart.label}` : 'Sample projects'}
          </h1>
          <p className="page-lede">
            Complete benches with real Arduino code: the parts, the wires and a sketch that
            compiles and fits the Uno. Open one and it lands on your bench.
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
            placeholder="Search sketches, parts, buses"
            aria-label="Search sample projects"
            data-testid="samples-search"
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

        <select
          className="page-select"
          aria-label="Filter samples by part"
          data-testid="samples-part-filter"
          value={partFilter ?? ''}
          onChange={(event) => onPartFilter(event.target.value || null)}
        >
          <option value="">Every part</option>
          {partOptions.map((option) => (
            <option key={option.type} value={option.type}>
              {option.label}
            </option>
          ))}
        </select>

        <div className="page-chips" role="tablist" aria-label="Sample categories">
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

        <span className="page-count" data-testid="samples-count">
          {visible.length} shown
        </span>
      </div>

      <div className="sample-grid" data-testid="samples-grid">
        {visible.map((sample, index) => {
          const project = projectOf(sample);
          const lines = project.sketch.split('\n');
          const isOpen = expanded === sample.id;
          const shown = isOpen ? lines : lines.slice(0, 8);
          const def = PART_DEFS[sample.partType];
          return (
            <article
              key={sample.id}
              className="sample-card"
              style={{ animationDelay: `${Math.min(index, 14) * 24}ms` }}
              data-testid={`sample-${sample.id}`}
            >
              <div className="sample-card-head">
                <span className={`level-stamp level-${sample.level}`}>
                  {LEVEL_LABEL[sample.level]}
                </span>
                <span className="sample-cat">
                  {PART_CATEGORIES.find((entry) => entry.id === sample.category)?.label}
                </span>
                <FidelityBadge fidelity={sample.fidelity as 'simulated' | 'model' | 'visual'} />
              </div>

              <h3 className="sample-card-title">{sample.name}</h3>
              <p className="sample-card-desc">{sample.description}</p>

              <div className="sample-chips">
                <button
                  type="button"
                  className="part-chip"
                  style={{ ['--chip' as string]: def?.accent ?? '#8a5a2b' }}
                  title={`Show only samples for the ${sample.partLabel}`}
                  onClick={() => onPartFilter(sample.partType)}
                >
                  {def?.shortLabel ?? sample.partType}
                </button>
                {sample.tags.map((tag) => (
                  <span key={tag} className="tag-chip">
                    {tag}
                  </span>
                ))}
              </div>

              <pre className="sample-code" data-open={isOpen ? 'true' : 'false'}>
                <code>{shown.join('\n')}</code>
                {!isOpen && lines.length > shown.length && (
                  <span className="sample-code-more">
                    … {lines.length - shown.length} more lines
                  </span>
                )}
              </pre>

              <div className="sample-actions">
                <button
                  type="button"
                  className="button button-run"
                  onClick={() => onLoad(sample)}
                >
                  Open on bench
                </button>
                <button
                  type="button"
                  className="button button-quiet"
                  aria-expanded={isOpen}
                  onClick={() => setExpanded(isOpen ? null : sample.id)}
                >
                  {isOpen ? 'Hide code' : `Show code (${lines.length})`}
                </button>
              </div>
            </article>
          );
        })}

        {visible.length === 0 && (
          <div className="palette-empty gallery-empty">
            <strong>No samples here yet.</strong>
            <p>
              {partFilter ? (
                <>
                  Nothing matches in this filter.{' '}
                  <button type="button" onClick={() => onPartFilter(null)}>
                    Show every sample
                  </button>
                </>
              ) : (
                <>
                  Try another word, or{' '}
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
                </>
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
