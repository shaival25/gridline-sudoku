import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { rooms } from "@/db/schema";
import {
  generatePuzzle,
  type Board,
  type Difficulty,
  type Mode,
} from "@/lib/sudoku";
import { addSeat, applyMove, removeSeat, updateNotes } from "@/lib/room-state";
import {
  characterOrDefault,
  type Character,
  isCharacter,
} from "@/lib/characters";

export type Seat = {
  id: string;
  token: string;
  name: string;
  character?: Character;
  score: number;
  mistakes: number;
  board: Board;
  notes: Record<number, number[]>;
  activity: string[];
  active: boolean;
};
export type Room = {
  code: string;
  mode: Mode;
  difficulty: Difficulty;
  puzzle: Board;
  solution: Board;
  sharedBoard: Board;
  seats: Seat[];
  started: boolean;
  startedAt: number | null;
  winner: string | null;
  createdAt: number;
};
export type PublicRoom = {
  code: string;
  mode: Mode;
  difficulty: Difficulty;
  puzzle: Board;
  board: Board;
  notes: Record<number, number[]>;
  seats: {
    id: string;
    name: string;
    character: Character;
    score: number;
    mistakes: number;
    progress: number;
    activity: string[];
  }[];
  selfId: string;
  started: boolean;
  startedAt: number | null;
  winner: string | null;
  version: number;
};
export type PublicLobby = {
  code: string;
  mode: Mode;
  difficulty: Difficulty;
  started: boolean;
  seats: { name: string; character: Character }[];
  selfCharacter?: Character;
  availableCharacters: Character[];
};

const randomId = (length: number): string =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(length)),
    (byte) => "abcdefghijklmnopqrstuvwxyz0123456789"[byte % 36],
  ).join("");
const validName = (name: unknown): string =>
  typeof name === "string" ? name.trim().slice(0, 20) : "";
const validDifficulty = (value: unknown): value is Difficulty =>
  ["easy", "medium", "hard", "expert"].includes(String(value));

export function newSeat(name: string, character: Character = "sam"): Seat {
  return {
    id: randomId(8),
    token: randomId(40),
    name: validName(name) || "Player",
    character,
    score: 0,
    mistakes: 0,
    board: Array(81).fill(0),
    notes: {},
    activity: [],
    active: true,
  };
}

export async function createRoom(input: {
  mode: Mode;
  difficulty: Difficulty;
  name: string;
  character?: Character;
}): Promise<{ room: Room; seat: Seat }> {
  const { puzzle, solution } = generatePuzzle(input.difficulty);
  const seat = newSeat(input.name, input.character ?? "sam");
  seat.board = [...puzzle];
  const room: Room = {
    code: randomId(6).toUpperCase(),
    mode: input.mode,
    difficulty: input.difficulty,
    puzzle,
    solution,
    sharedBoard: [...puzzle],
    seats: [seat],
    started: false,
    startedAt: null,
    winner: null,
    createdAt: Date.now(),
  };
  await getDb()
    .insert(rooms)
    .values({
      code: room.code,
      state: JSON.stringify(room),
      version: 0,
      updatedAt: room.createdAt,
    });
  return { room, seat };
}

async function read(
  code: string,
): Promise<{ room: Room; version: number } | null> {
  const result = await getDb()
    .select()
    .from(rooms)
    .where(eq(rooms.code, code))
    .get();
  return result
    ? { room: JSON.parse(result.state) as Room, version: result.version }
    : null;
}

export async function updateRoom<T>(
  code: string,
  change: (
    room: Room,
  ) => { room: Room; result: T } | Promise<{ room: Room; result: T }>,
): Promise<{ room: Room; version: number; result: T }> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const current = await read(code);
    if (!current) throw new Error("ROOM_NOT_FOUND");
    const { room, result } = await change(current.room);
    const updated = await getDb()
      .update(rooms)
      .set({
        state: JSON.stringify(room),
        version: current.version + 1,
        updatedAt: Date.now(),
      })
      .where(and(eq(rooms.code, code), eq(rooms.version, current.version)))
      .run();
    if (updated.meta.changes === 1)
      return { room, version: current.version + 1, result };
  }
  throw new Error("ROOM_BUSY");
}

export async function getPublicRoom(
  code: string,
  token: string,
): Promise<{ room: PublicRoom; version: number } | null> {
  const current = await read(code);
  if (!current) return null;
  const seat = current.room.seats.find(
    (player) => player.token === token && player.active,
  );
  if (!seat) return null;
  const board =
    current.room.mode === "shared" ? current.room.sharedBoard : seat.board;
  const hidden = !current.room.started;
  const seats = current.room.seats.map((player) => ({
    id: player.id,
    name: player.name,
    character: characterOrDefault(player.character),
    score: player.score,
    mistakes: player.mistakes,
    progress: player.board.reduce(
      (count, value, index) =>
        count + (current.room.puzzle[index] === 0 && value !== 0 ? 1 : 0),
      0,
    ),
    activity: player.activity.slice(0, 3),
  }));
  return {
    room: {
      code,
      mode: current.room.mode,
      difficulty: current.room.difficulty,
      puzzle: hidden ? Array<number>(81).fill(0) : current.room.puzzle,
      board: hidden ? Array<number>(81).fill(0) : board,
      notes: hidden ? {} : seat.notes,
      seats,
      selfId: seat.id,
      started: current.room.started,
      startedAt: current.room.startedAt,
      winner: current.room.winner,
      version: current.version,
    },
    version: current.version,
  };
}

export async function getPublicLobby(
  code: string,
  token = "",
): Promise<PublicLobby | null> {
  const current = await read(code);
  if (!current) return null;
  const ownSeat = current.room.seats.find(
    (seat) => seat.active && seat.token === token,
  );
  const seats = current.room.seats.map((seat) => ({
    name: seat.name,
    character: characterOrDefault(seat.character),
  }));
  const taken = new Set(seats.map((seat) => seat.character));
  return {
    code,
    mode: current.room.mode,
    difficulty: current.room.difficulty,
    started: current.room.started,
    seats,
    ...(ownSeat
      ? { selfCharacter: characterOrDefault(ownSeat.character) }
      : {}),
    availableCharacters: (["sam", "tish"] as const).filter(
      (character) => !taken.has(character),
    ),
  };
}

export async function joinRoom(
  code: string,
  nameInput: unknown,
  returningToken?: string,
  character: Character = "sam",
): Promise<{ room: Room; version: number; seat: Seat }> {
  const result = await updateRoom(code, (room) => {
    if (returningToken) {
      const existing = room.seats.find(
        (seat) => seat.token === returningToken && seat.active,
      );
      if (existing) return { room, result: existing };
    }
    const seat = newSeat(validName(nameInput), character);
    return { room, result: addSeat(room, seat) };
  });
  return { ...result, seat: result.result };
}

export async function enterMove(
  code: string,
  token: string,
  index: number,
  value: number,
): Promise<void> {
  await updateRoom(code, (room) => {
    applyMove(room, token, index, value);
    return { room, result: undefined };
  });
}

export async function saveNotes(
  code: string,
  token: string,
  index: number,
  values: unknown,
): Promise<void> {
  await updateRoom(code, (room) => {
    updateNotes(room, token, index, values);
    return { room, result: undefined };
  });
}

export async function leaveRoom(code: string, token: string): Promise<void> {
  await updateRoom(code, (room) => {
    removeSeat(room, token);
    return { room, result: undefined };
  });
}

export const isDifficulty = validDifficulty;
export { isCharacter };
export const isMode = (mode: unknown): mode is Mode =>
  mode === "shared" || mode === "race";
