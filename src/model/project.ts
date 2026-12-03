import { z } from 'zod';
import {
  MAX_PARTS,
  MAX_PROJECT_BYTES,
  MAX_SKETCH_BYTES,
  MAX_WIRES,
  PROJECT_SCHEMA_VERSION,
  STORAGE_BACKUP_KEY,
  STORAGE_KEY,
  type PartInstance,
  type Project,
  type Rotation,
} from './types';
import { PART_DEFS, isPartType } from './parts';

const rotationSchema = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);

const endpointSchema = z.object({
  part: z.string().min(1).max(80),
  pin: z.string().min(1).max(40),
});

const partSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.string().min(1).max(40),
  x: z.number().finite().min(-10_000).max(10_000),
  y: z.number().finite().min(-10_000).max(10_000),
  rotation: rotationSchema,
  properties: z.record(
    z.string().max(40),
    z.union([z.string().max(200), z.number().finite(), z.boolean()]),
  ),
});

const wireSchema = z.object({
  id: z.string().min(1).max(80),
  from: endpointSchema,
  to: endpointSchema,
  color: z.string().min(1).max(32),
});

const boardSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal('arduino-uno'),
  x: z.number().finite().min(-10_000).max(10_000),
  y: z.number().finite().min(-10_000).max(10_000),
  rotation: rotationSchema,
});

const rawProjectSchema = z.object({
  schemaVersion: z.literal(PROJECT_SCHEMA_VERSION),
  // An empty project name is allowed: the bench works fine without one and
  // rejecting it used to make the autosave write a file that could not be
  // loaded again.
  name: z.string().max(80),
  board: boardSchema,
  parts: z.array(partSchema).max(MAX_PARTS),
  wires: z.array(wireSchema).max(MAX_WIRES),
  sketch: z.string().max(MAX_SKETCH_BYTES),
});

function validateProject(
  project: z.infer<typeof rawProjectSchema>,
  ctx: z.RefinementCtx,
): void {
  const ids = new Set<string>([project.board.id]);
  if (project.board.id.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['board', 'id'], message: 'Board id is required' });
  }
  project.parts.forEach((part, index) => {
    if (ids.has(part.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['parts', index, 'id'],
        message: `Duplicate id "${part.id}"`,
      });
    }
    ids.add(part.id);
    if (!isPartType(part.type)) {
      ctx.addIssue({
        code: 'custom',
        path: ['parts', index, 'type'],
        message: `Unknown part type "${part.type}"`,
      });
    }
  });

  const wireIds = new Set<string>();
  project.wires.forEach((wire, index) => {
    if (wireIds.has(wire.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['wires', index, 'id'],
        message: `Duplicate wire id "${wire.id}"`,
      });
    }
    wireIds.add(wire.id);

    for (const [side, endpoint] of [
      ['from', wire.from],
      ['to', wire.to],
    ] as const) {
      if (endpoint.part === project.board.id) {
        if (!PART_DEFS['arduino-uno'].pins.includes(endpoint.pin)) {
          ctx.addIssue({
            code: 'custom',
            path: ['wires', index, side, 'pin'],
            message: `Unknown Uno pin "${endpoint.pin}"`,
          });
        }
        continue;
      }
      const part = project.parts.find((candidate) => candidate.id === endpoint.part);
      if (!part) {
        ctx.addIssue({
          code: 'custom',
          path: ['wires', index, side, 'part'],
          message: `Wire references missing part "${endpoint.part}"`,
        });
        continue;
      }
      if (!isPartType(part.type)) continue;
      if (!PART_DEFS[part.type].pins.includes(endpoint.pin)) {
        ctx.addIssue({
          code: 'custom',
          path: ['wires', index, side, 'pin'],
          message: `Unknown pin "${endpoint.pin}" on ${part.type}`,
        });
      }
    }
    if (wire.from.part === wire.to.part && wire.from.pin === wire.to.pin) {
      ctx.addIssue({
        code: 'custom',
        path: ['wires', index],
        message: 'A wire cannot connect a pin to itself',
      });
    }
  });
}

export const projectSchema = rawProjectSchema.superRefine(validateProject);

export type ParseResult =
  | { ok: true; project: Project; warnings: string[] }
  | { ok: false; error: string };

function formatZodError(error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return 'Invalid project data';
  const path = first.path.length ? `${first.path.join('.')}: ` : '';
  return `${path}${first.message}`;
}

export interface ParseOptions {
  /**
   * Largest sketch that is accepted. Defaults to the limit used when saving;
   * loading is more forgiving so that a project with a huge sketch is not
   * thrown away.
   */
  maxSketchBytes?: number;
}

export function parseProject(input: unknown, options: ParseOptions = {}): ParseResult {
  const maxSketchBytes = options.maxSketchBytes ?? MAX_SKETCH_BYTES;
  const schema =
    maxSketchBytes === MAX_SKETCH_BYTES
      ? projectSchema
      : rawProjectSchema.extend({ sketch: z.string().max(maxSketchBytes) }).superRefine(validateProject);
  const result = schema.safeParse(input);
  if (!result.success) return { ok: false, error: formatZodError(result.error) };
  const warnings: string[] = [];
  if (result.data.sketch.length > MAX_SKETCH_BYTES) {
    warnings.push(
      `The sketch is ${result.data.sketch.length.toLocaleString()} bytes, larger than the ${MAX_SKETCH_BYTES.toLocaleString()} byte editor limit. It may not compile.`,
    );
  }
  return { ok: true, project: result.data as Project, warnings };
}

export function parseProjectJson(text: string): ParseResult {
  if (text.length > MAX_PROJECT_BYTES) {
    return { ok: false, error: 'Project file is larger than the 2 MiB limit' };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: 'File is not valid JSON' };
  }
  // Be forgiving on load: a sketch that is larger than the editor limit is
  // still worth keeping, the user can trim it afterwards.
  return parseProject(json, { maxSketchBytes: MAX_PROJECT_BYTES });
}

export function loadStoredProject(): ParseResult | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  const result = parseProjectJson(raw);
  if (!result.ok) {
    try {
      localStorage.setItem(STORAGE_BACKUP_KEY, raw);
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage may be unavailable; the caller still gets a useful error.
    }
  }
  return result;
}

/** Read the untouched copy that is kept when a project fails to load. */
export function loadStoredBackup(): ParseResult | null {
  try {
    const raw = localStorage.getItem(STORAGE_BACKUP_KEY);
    if (!raw) return null;
    return parseProjectJson(raw);
  } catch {
    return null;
  }
}

export function hasStoredBackup(): boolean {
  try {
    return Boolean(localStorage.getItem(STORAGE_BACKUP_KEY));
  } catch {
    return false;
  }
}

export function clearStoredBackup(): void {
  try {
    localStorage.removeItem(STORAGE_BACKUP_KEY);
  } catch {
    // Nothing to do.
  }
}

export function saveStoredProject(project: Project): { ok: boolean; error?: string } {
  // Validate before writing: storing a project that cannot be parsed again
  // would lose the user's work on the next reload.
  const validation = parseProject(project);
  if (!validation.ok) {
    return { ok: false, error: `Could not autosave: ${validation.error}` };
  }
  try {
    const serialized = JSON.stringify(project);
    if (serialized.length > MAX_PROJECT_BYTES) {
      return { ok: false, error: 'Project is too large to autosave' };
    }
    localStorage.setItem(STORAGE_KEY, serialized);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Autosave failed' };
  }
}

export function newId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${random}`;
}

export function createPart(type: PartInstance['type'], x: number, y: number): PartInstance {
  return {
    id: newId(type),
    type,
    x,
    y,
    rotation: 0,
    properties: { ...PART_DEFS[type].defaults },
  };
}

export function rotationIsValid(value: number): value is Rotation {
  return value === 0 || value === 90 || value === 180 || value === 270;
}
