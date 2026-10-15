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
  return !current || current.version < snapshot.version ? snapshot : current;
}

export async function consumeRoomStream(
  body: ReadableStream<Uint8Array>,
  onSnapshot: (room: PublicRoom) => void,
  signal: AbortSignal,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let complete = false;
  const readLine = (line: string): void => {
    if (!line || signal.aborted) return;
    const message = JSON.parse(line) as { room?: PublicRoom; ping?: boolean };
    if (message.room && Number.isInteger(message.room.version))
      onSnapshot(message.room);
  };
  const cancel = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (signal.aborted) {
        complete = true;
        break;
      }
      if (done) {
        complete = true;
        break;
      }
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) readLine(line);
    }
    if (signal.aborted) complete = true;
    else {
      pending += decoder.decode();
      readLine(pending);
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function visibleRoom(
  room: PublicRoom,
  pending: PendingRoomInputs,
): { board: Board; notes: Record<number, number[]> } {
  const board = [...room.board];
  const notes = { ...room.notes };
  if (!room.started || room.paused || room.winner) return { board, notes };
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
