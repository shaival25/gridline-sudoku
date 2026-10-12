import { candidatesFor, scoreFor } from "@/lib/sudoku";
import { characterOrDefault } from "@/lib/characters";
import type { PublicRoom, Room, Seat } from "@/lib/rooms";

const cleanName = (name: unknown): string =>
  typeof name === "string" ? name.trim().slice(0, 20) : "";

export function projectPublicRoom(
  room: Room,
  code: string,
  token: string,
  version: number,
): PublicRoom | null {
  const seat = room.seats.find(
    (player) => player.token === token && player.active,
  );
  if (!seat) return null;
  const board = room.mode === "shared" ? room.sharedBoard : seat.board;
  const hidden = !room.started;
  const seats = room.seats.map((player) => ({
    id: player.id,
    name: player.name,
    character: characterOrDefault(player.character),
    score: player.score,
    mistakes: player.mistakes,
    progress: player.board.reduce(
      (count, value, index) =>
        count + (room.puzzle[index] === 0 && value !== 0 ? 1 : 0),
      0,
    ),
    activity: player.activity.slice(0, 3),
  }));
  return {
    code,
    mode: room.mode,
    difficulty: room.difficulty,
    puzzle: hidden ? Array<number>(81).fill(0) : room.puzzle,
    board: hidden ? Array<number>(81).fill(0) : board,
    notes: hidden ? {} : seat.notes,
    seats,
    selfId: seat.id,
    started: room.started,
    startedAt: room.startedAt,
    winner: room.winner,
    version,
  };
}

export function addSeat(room: Room, seat: Seat): Seat {
  if (room.started || room.seats.length >= 2) throw new Error("ROOM_FULL");
  const character = characterOrDefault(seat.character);
  if (
    room.seats.some(
      (player) => characterOrDefault(player.character) === character,
    )
  )
    throw new Error("CHARACTER_TAKEN");
  seat.name = cleanName(seat.name) || "Player";
  seat.character = character;
  seat.board = [...room.puzzle];
  room.seats.push(seat);
  room.started = room.seats.length === 2;
  room.startedAt = room.started ? Date.now() : null;
  return seat;
}

export function applyMove(
  room: Room,
  token: string,
  index: number,
  value: number,
): { outcome: "correct" | "incorrect" | "occupied"; points: number } {
  const seat = room.seats.find(
    (player) => player.token === token && player.active,
  );
  if (!seat) throw new Error("UNAUTHORIZED");
  if (
    !room.started ||
    room.winner ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= 81 ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 9
  )
    throw new Error("INVALID_MOVE");
  const board = room.mode === "shared" ? room.sharedBoard : seat.board;
  if (room.puzzle[index] || board[index])
    return { outcome: "occupied", points: 0 };
  if (room.solution[index] !== value) {
    seat.mistakes += 1;
    return { outcome: "incorrect", points: 0 };
  }
  const points = scoreFor(room.difficulty, candidatesFor(board, index).length);
  board[index] = value;
  if (room.mode === "shared") room.sharedBoard = board;
  seat.board[index] = value;
  seat.score += points;
  if (room.mode === "shared") {
    for (const player of room.seats) player.notes[index] = [];
  } else seat.notes[index] = [];
  seat.activity.unshift(`${seat.name} filled a square +${points}`);
  for (const player of room.seats)
    player.activity = player.activity.slice(0, 3);
  if (room.mode === "race" && board.every(Boolean)) room.winner = seat.id;
  if (room.mode === "shared" && room.sharedBoard.every(Boolean)) {
    const [first, second] = room.seats;
    room.winner =
      first!.score === second!.score
        ? "draw"
        : first!.score > second!.score
          ? first!.id
          : second!.id;
  }
  return { outcome: "correct", points };
}

export function updateNotes(
  room: Room,
  token: string,
  index: number,
  values: unknown,
): void {
  const seat = room.seats.find(
    (player) => player.token === token && player.active,
  );
  if (!seat) throw new Error("UNAUTHORIZED");
  if (
    !room.started ||
    room.winner ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= 81 ||
    room.puzzle[index]
  )
    throw new Error("INVALID_MOVE");
  const board = room.mode === "shared" ? room.sharedBoard : seat.board;
  if (board[index]) return;
  seat.notes[index] = Array.isArray(values)
    ? [
        ...new Set(
          values.filter(
            (value): value is number =>
              Number.isInteger(value) && value >= 1 && value <= 9,
          ),
        ),
      ]
    : [];
}

export function removeSeat(room: Room, token: string): void {
  const seat = room.seats.find(
    (player) => player.token === token && player.active,
  );
  if (!seat) throw new Error("UNAUTHORIZED");
  if (room.started) seat.active = false;
  else room.seats = room.seats.filter((player) => player.id !== seat.id);
}
