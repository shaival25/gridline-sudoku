import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { rooms } from "@/db/schema";
import {
  generatePuzzle,
  type Board,
  type Difficulty,
  type Mode,
} from "@/lib/sudoku";
import {
  addSeat,
  applyMove,
  projectPublicRoom,
  removeSeat,
  updateNotes,
  syncRoomClock,
  updatePresence,
} from "@/lib/room-state";
import {
  characterOrDefault,
  type Character,
  isCharacter,
} from "@/lib/characters";

export type Presence = { session: string; sequence: number; focused: boolean; lastSeenAt: number; awaySince?: number | null };
export type RoomClock = { elapsedMs: number; runningSince: number | null };

export type Seat = {
  presence?: Presence;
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
  clock?: RoomClock;
  winnerReason?: "forfeit";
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
  paused: boolean;
  winnerReason?: "forfeit";
  forfeitAt: number | null;
  clock: RoomClock;
  serverNow: number;
  presenceSession: string;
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
    ready: boolean;
    awaySince: number | null;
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

const roomCache = new Map<
  string,
  { room: Room; version: number; cachedAt: number }
>();
const roomCacheTtl = 500;
const roomCacheLimit = 100;
let roomCacheRevision = 0;

function cacheRoom(
  code: string,
  room: Room,
  version: number,
  readRevision = roomCacheRevision,
): void {
  if (readRevision !== roomCacheRevision) return;
  const cached = roomCache.get(code);
  if (cached && cached.version > version) return;
  roomCache.delete(code);
  roomCache.set(code, {
    room: structuredClone(room),
    version,
    cachedAt: Date.now(),
  });
  if (roomCache.size > roomCacheLimit)
    roomCache.delete(roomCache.keys().next().value!);
  roomCacheRevision += 1;
}

function cachedRoom(
  code: string,
): { room: Room; version: number } | null {
  const cached = roomCache.get(code);
  if (!cached) return null;
  if (Date.now() - cached.cachedAt >= roomCacheTtl) {
    roomCache.delete(code);
    return null;
  }
  return { room: cached.room, version: cached.version };
}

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
    presence: { session: randomId(24), sequence: 0, focused: false, lastSeenAt: Date.now() },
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
    clock: { elapsedMs: 0, runningSince: null },
  };
  await getDb()
    .insert(rooms)
    .values({
      code: room.code,
      state: JSON.stringify(room),
      version: 0,
      updatedAt: room.createdAt,
    });
  cacheRoom(room.code, room, 0);
  return { room, seat };
}

async function read(
  code: string,
): Promise<{ room: Room; version: number } | null> {
  const readRevision = roomCacheRevision;
  const result = await getDb()
    .select()
    .from(rooms)
    .where(eq(rooms.code, code))
    .get();
  if (!result) return null;
  const room = JSON.parse(result.state) as Room;
  cacheRoom(code, room, result.version, readRevision);
  return { room, version: result.version };
}

export async function updateRoom<T>(
  code: string,
  change: (
    room: Room,
  ) => { room: Room; result: T } | Promise<{ room: Room; result: T }>,
): Promise<{ room: Room; version: number; result: T }> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const cached = attempt === 0 ? cachedRoom(code) : null;
    let current = cached ?? (await read(code));
    if (!current) throw new Error("ROOM_NOT_FOUND");
    let changed: { room: Room; result: T };
    try {
      const next = structuredClone(current.room);
      syncRoomClock(next);
      changed = await change(next);
    } catch (error) {
      if (!cached) throw error;
      current = await read(code);
      if (!current) throw new Error("ROOM_NOT_FOUND");
      const next = structuredClone(current.room);
      syncRoomClock(next);
      changed = await change(next);
    }
    syncRoomClock(changed.room);
    const updated = await getDb()
      .update(rooms)
      .set({
        state: JSON.stringify(changed.room),
        version: current.version + 1,
        updatedAt: Date.now(),
      })
      .where(and(eq(rooms.code, code), eq(rooms.version, current.version)))
      .run();
    if (updated.meta.changes === 1) {
      cacheRoom(code, changed.room, current.version + 1);
      return {
        room: changed.room,
        version: current.version + 1,
        result: changed.result,
      };
    }
  }
  throw new Error("ROOM_BUSY");
}

export async function getPublicRoom(
  code: string,
  token: string,
): Promise<{ room: PublicRoom; version: number } | null> {
  let current = await read(code);
  if (!current) return null;
  if (!current.room.seats.some((seat) => seat.active && seat.token === token)) return null;
  // Persist lease expiry using the same CAS as moves, so all clients agree.
  const checked = structuredClone(current.room);
  syncRoomClock(checked);
  if (JSON.stringify(checked) !== JSON.stringify(current.room)) {
    const updated = await updateRoom(code, (room) => ({ room, result: undefined }));
    current = { room: updated.room, version: updated.version };
  }
  const room = projectPublicRoom(current.room, code, token, current.version);
  return room ? { room, version: current.version } : null;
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
      if (existing) {
        // Rejoining takes over this seat; delayed events from the old tab are ignored.
        existing.presence = { session: randomId(24), sequence: 0, focused: false, lastSeenAt: Date.now(), awaySince: existing.presence?.awaySince ?? Date.now() };
        return { room, result: existing };
      }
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
): Promise<{
  room: PublicRoom;
  version: number;
  outcome: "correct" | "incorrect" | "occupied";
  points: number;
}> {
  const updated = await updateRoom(code, (room) => {
    const result = applyMove(room, token, index, value);
    return { room, result };
  });
  const room = projectPublicRoom(updated.room, code, token, updated.version);
  if (!room) throw new Error("UNAUTHORIZED");
  return { room, version: updated.version, ...updated.result };
}

export async function saveNotes(
  code: string,
  token: string,
  index: number,
  values: unknown,
): Promise<{ room: PublicRoom; version: number }> {
  const updated = await updateRoom(code, (room) => {
    updateNotes(room, token, index, values);
    return { room, result: undefined };
  });
  const room = projectPublicRoom(updated.room, code, token, updated.version);
  if (!room) throw new Error("UNAUTHORIZED");
  return { room, version: updated.version };
}

export async function savePresence(
  code: string, token: string, session: string, sequence: number, focused: boolean,
): Promise<{ room: PublicRoom; version: number }> {
  const updated = await updateRoom(code, (room) => {
    updatePresence(room, token, session, sequence, focused);
    return { room, result: undefined };
  });
  const room = projectPublicRoom(updated.room, code, token, updated.version);
  if (!room) throw new Error("UNAUTHORIZED");
  return { room, version: updated.version };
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
