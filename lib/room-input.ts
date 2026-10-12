import type { Board } from "@/lib/sudoku";
import type { PublicRoom } from "@/lib/rooms";

export type PendingRoomInputs = {
  moves: Record<number, { value: number; id: number }>;
  notes: Record<number, { values: number[]; id: number }>;
};

export function latestRoom(
  current: PublicRoom | null,
  snapshot: PublicRoom,
): PublicRoom {
  return !current || current.version <= snapshot.version ? snapshot : current;
}

export function visibleRoom(
  room: PublicRoom,
  pending: PendingRoomInputs,
): { board: Board; notes: Record<number, number[]> } {
  const board = [...room.board];
  const notes = { ...room.notes };
  if (!room.started || room.winner) return { board, notes };
  for (const [index, move] of Object.entries(pending.moves))
    if (!board[Number(index)]) board[Number(index)] = move.value;
  for (const [index, note] of Object.entries(pending.notes))
    if (!board[Number(index)]) notes[Number(index)] = note.values;
  return { board, notes };
}

export function toggleNote(values: number[], value: number): number[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}
