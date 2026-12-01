import type { Project } from '../model/types';
import type { SimConfig } from './messages';

export function toSimConfig(project: Project): SimConfig {
  return {
    boardId: project.board.id,
    parts: project.parts.map((part) => ({
      id: part.id,
      type: part.type,
      properties: { ...part.properties },
    })),
    wires: project.wires.map((wire) => ({
      from: { ...wire.from },
      to: { ...wire.to },
    })),
  };
}
