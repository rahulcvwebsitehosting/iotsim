export type Selection =
  | { kind: 'board' }
  | { kind: 'part'; id: string }
  | { kind: 'wire'; id: string }
  | null;
