import { describe, expect, it } from 'vitest';
import { parseProject, parseProjectJson, saveStoredProject } from './project';
import { blinkExample } from './examples';
import type { Project } from './types';

describe('project schema', () => {
  it('accepts an empty project name', () => {
    const project = { ...blinkExample(), name: '' };
    const result = parseProject(project);
    expect(result.ok).toBe(true);
  });

  it('rejects a wire that points at a pin that does not exist', () => {
    const project = blinkExample();
    project.wires = [
      {
        id: 'w1',
        from: { part: project.board.id, pin: '13' },
        to: { part: project.board.id, pin: '99' },
        color: '#22c55e',
      },
    ];
    const result = parseProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Unknown Uno pin');
  });

  it('rejects a wire that points at a part that was deleted', () => {
    const project = blinkExample();
    project.wires = [
      {
        id: 'w1',
        from: { part: project.board.id, pin: '13' },
        to: { part: 'ghost-part', pin: 'A' },
        color: '#22c55e',
      },
    ];
    const result = parseProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('missing part');
  });

  it('refuses to autosave a project that cannot be loaded again', () => {
    const project = blinkExample();
    project.parts = [
      ...project.parts,
      {
        id: project.parts[0]?.id ?? 'dup',
        type: project.parts[0]?.type ?? 'wokwi-led',
        x: 0,
        y: 0,
        rotation: 0,
        properties: {},
      },
    ];
    const result = saveStoredProject(project as Project);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Could not autosave');
  });

  it('loads a project with an oversized sketch but warns about it', () => {
    const project = { ...blinkExample(), sketch: 'x'.repeat(300 * 1024) };
    const text = JSON.stringify(project);
    const result = parseProjectJson(text);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.warnings.join(' ')).toContain('larger than');
      expect(result.project.sketch.length).toBe(300 * 1024);
    }
  });

  it('rejects a file that is not JSON', () => {
    const result = parseProjectJson('{ not json');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('not valid JSON');
  });
});
