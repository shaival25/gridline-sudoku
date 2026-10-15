import assert from "node:assert/strict";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  resolve: { alias: { "@": process.cwd() } },
});
try {
  const { candidatesFor, countSolutions, generatePuzzle, scoreFor } =
    await vite.ssrLoadModule("/lib/sudoku.ts");
  const { addSeat, applyMove, removeSeat, updateNotes } =
    await vite.ssrLoadModule("/lib/room-state.ts");
  const { consumeRoomStream, latestRoom, toggleNote, visibleRoom } =
    await vite.ssrLoadModule("/lib/room-input.ts");
  const { characterOrDefault, isCharacter } =
    await vite.ssrLoadModule("/lib/characters.ts");

  assert.equal(isCharacter("sam"), true);
  assert.equal(isCharacter("tish"), true);
  assert.equal(isCharacter("alex"), false);
  assert.equal(characterOrDefault("tish"), "tish");
  assert.equal(characterOrDefault(undefined), "sam");
  assert.equal(characterOrDefault("legacy-seat-value"), "sam");

  for (const difficulty of ["easy", "medium", "hard", "expert"]) {
    const puzzle = generatePuzzle(difficulty);
    assert.equal(
      countSolutions(puzzle.puzzle),
      1,
      difficulty + " puzzle must have one solution",
    );
    assert.equal(puzzle.solution.length, 81);
    for (let row = 0; row < 9; row += 1) {
      assert.deepEqual(
        new Set(puzzle.solution.slice(row * 9, row * 9 + 9)),
        new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]),
      );
      assert.deepEqual(
        new Set(
          Array.from(
            { length: 9 },
            (_, column) => puzzle.solution[row + column * 9],
          ),
        ),
        new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]),
      );
    }
    for (let boxRow = 0; boxRow < 3; boxRow += 1)
      for (let boxColumn = 0; boxColumn < 3; boxColumn += 1) {
        const values = Array.from(
          { length: 9 },
          (_, index) =>
            puzzle.solution[
              boxRow * 27 +
                boxColumn * 3 +
                Math.floor(index / 3) * 9 +
                (index % 3)
            ],
        );
        assert.deepEqual(new Set(values), new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]));
      }
  }
  assert.equal(
    countSolutions([1, 1, ...Array(79).fill(0)]),
    0,
    "duplicate givens must be rejected",
  );

  const solution = [
    ..."534678912672195348198342567859761423426853791713924856961537284287419635345286179",
  ].map(Number);
  const puzzle = [...solution];
  puzzle[40] = 0;
  puzzle[41] = 0;
  const seat = (id, token) => ({
    id,
    token,
    name: id,
    score: 0,
    mistakes: 0,
    board: [...puzzle],
    notes: {},
    activity: [],
    active: true,
    presence: { session: id, sequence: 1, focused: true, lastSeenAt: Date.now() },
  });
  const first = seat("first", "one"),
    second = seat("second", "two");
  const shared = {
    code: "ABC123",
    mode: "shared",
    difficulty: "medium",
    puzzle,
    solution,
    sharedBoard: [...puzzle],
    seats: [first, second],
    started: true,
    startedAt: Date.now(),
    winner: null,
    createdAt: Date.now(),
  };
  const publicRoom = {
    code: shared.code,
    mode: "shared",
    difficulty: "medium",
    puzzle: [...puzzle],
    board: [...puzzle],
    notes: { 40: [2] },
    seats: [],
    selfId: "first",
    started: true,
    startedAt: Date.now(),
    winner: null,
    version: 2,
  };
  const pendingInputs = {
    moves: { 40: { value: 3, id: 1 } },
    notes: { 41: { values: [4], id: 2 } },
  };
  const pendingView = visibleRoom(publicRoom, pendingInputs);
  assert.equal(pendingView.board[40], 3, "pending guesses display immediately");
  assert.equal(pendingView.notes[40][0], 2);
  assert.deepEqual(pendingView.notes[41], [4]);
  assert.equal(publicRoom.board[40], 0, "overlays leave confirmed room data intact");
  assert.deepEqual(publicRoom.notes[40], [2]);
  assert.equal(
    visibleRoom({ ...publicRoom, started: false }, pendingInputs).board[40],
    0,
    "lobby snapshots never reveal pending puzzle input",
  );
  assert.equal(
    latestRoom(publicRoom, { ...publicRoom, version: 2 }),
    publicRoom,
    "equal-version snapshots do not replace current room state",
  );
  assert.equal(
    latestRoom(publicRoom, { ...publicRoom, version: 1 }),
    publicRoom,
    "older polls cannot replace a confirmed snapshot",
  );
  const nextPublicRoom = { ...publicRoom, version: 3 };
  assert.equal(
    visibleRoom(nextPublicRoom, pendingInputs).board[40],
    3,
    "pending input survives a newer poll while the square remains empty",
  );
  const claimedRoom = {
    ...nextPublicRoom,
    board: nextPublicRoom.board.map((item, index) =>
      index === 40 ? solution[40] : item,
    ),
  };
  assert.equal(
    visibleRoom(claimedRoom, pendingInputs).board[40],
    solution[40],
    "an authoritative competing claim hides a pending guess",
  );
  assert.equal(
    visibleRoom({ ...nextPublicRoom, winner: "first" }, pendingInputs).board[
      40
    ],
    0,
    "finished rooms never display an unconfirmed guess",
  );
  assert.deepEqual(toggleNote(toggleNote([], 4), 7), [4, 7]);
  assert.deepEqual(
    toggleNote(toggleNote(toggleNote([], 4), 7), 4),
    [7],
    "rapid note toggles compose against the latest local intent",
  );
  updateNotes(shared, first.token, 40, [3, 3, 20, 2]);
  assert.deepEqual(
    first.notes[40],
    [3, 2],
    "notes are unique, private, and limited to digits 1-9",
  );
  updateNotes(shared, second.token, 40, [8]);
  const wrongMove = applyMove(shared, first.token, 40, 9);
  assert.deepEqual(wrongMove, { outcome: "incorrect", points: 0 });
  assert.equal(first.score, 0, "wrong answers award no points");
  assert.equal(first.mistakes, 1);
  const winningMove = applyMove(shared, first.token, 40, solution[40]);
  assert.equal(winningMove.outcome, "correct");
  const earned = first.score;
  const duplicateMove = applyMove(shared, second.token, 40, solution[40]);
  assert.deepEqual(duplicateMove, { outcome: "occupied", points: 0 });
  assert.equal(first.score, earned, "one cell awards points only once");
  assert.equal(second.score, 0);
  assert.deepEqual(first.notes[40], []);
  assert.deepEqual(
    second.notes[40],
    [],
    "a confirmed fill clears both players' private notes",
  );
  const parallelPuzzle = [...puzzle];
  parallelPuzzle[42] = 0;
  const parallelRoom = {
    ...shared,
    puzzle: parallelPuzzle,
    sharedBoard: [...parallelPuzzle],
    seats: [seat("parallel-a", "parallel-a"), seat("parallel-b", "parallel-b")],
    winner: null,
  };
  parallelRoom.seats[0].board = [...parallelPuzzle];
  parallelRoom.seats[1].board = [...parallelPuzzle];
  const [moveA, moveB] = await Promise.all([
    Promise.resolve().then(() =>
      applyMove(parallelRoom, "parallel-a", 40, solution[40]),
    ),
    Promise.resolve().then(() =>
      applyMove(parallelRoom, "parallel-b", 41, solution[41]),
    ),
  ]);
  assert.equal(moveA.outcome, "correct");
  assert.equal(moveB.outcome, "correct");
  assert.equal(parallelRoom.seats[0].score, moveA.points);
  assert.equal(parallelRoom.seats[1].score, moveB.points);
  const claimed = applyMove(parallelRoom, "parallel-b", 40, solution[40]);
  assert.deepEqual(claimed, { outcome: "occupied", points: 0 });

  const { projectPublicRoom } = await vite.ssrLoadModule("/lib/room-state.ts");
  first.notes[40] = [3];
  second.notes[40] = [8];
  const firstView = projectPublicRoom(shared, shared.code, first.token, 7);
  const secondView = projectPublicRoom(shared, shared.code, second.token, 7);
  assert.deepEqual(firstView.notes[40], [3]);
  assert.deepEqual(secondView.notes[40], [8]);
  assert.equal(firstView.version, 7);
  assert.equal("solution" in firstView, false);
  assert.equal("token" in firstView.seats[0], false);
  const raceFirst = seat("race-first", "race-first");
  const raceSecond = seat("race-second", "race-second");
  raceFirst.board[40] = solution[40];
  raceSecond.board[41] = solution[41];
  const raceView = projectPublicRoom(
    { ...shared, mode: "race", seats: [raceFirst, raceSecond] },
    shared.code,
    raceFirst.token,
    7,
  );
  assert.equal(raceView.board[40], solution[40]);
  assert.equal(
    raceView.board[41],
    0,
    "race snapshots contain only the current seat's board",
  );
  assert.equal(projectPublicRoom(shared, shared.code, "revoked", 8), null);
  const hiddenView = projectPublicRoom(
    { ...shared, started: false },
    shared.code,
    first.token,
    8,
  );
  assert.equal(hiddenView.puzzle.every((value) => value === 0), true);
  assert.equal(hiddenView.board.every((value) => value === 0), true);
  assert.deepEqual(hiddenView.notes, {});

  const streamRoom = { ...firstView, version: 9 };
  const streamLine = new TextEncoder().encode(
    JSON.stringify({ room: streamRoom, version: 9 }) + '\n{"ping":true}\n',
  );
  const streamed = [];
  const chunkedBody = new ReadableStream({
    start(controller) {
      controller.enqueue(streamLine.slice(0, 17));
      controller.enqueue(streamLine.slice(17));
      controller.close();
    },
  });
  await consumeRoomStream(
    chunkedBody,
    (snapshot) => streamed.push(snapshot),
    new AbortController().signal,
  );
  assert.deepEqual(streamed, [streamRoom]);
  let streamCancelled = false;
  const abortController = new AbortController();
  const waitingBody = new ReadableStream({
    cancel() {
      streamCancelled = true;
    },
  });
  const consuming = consumeRoomStream(
    waitingBody,
    () => assert.fail("an empty stream cannot yield a room"),
    abortController.signal,
  );
  abortController.abort();
  await consuming;
  assert.equal(
    streamCancelled,
    true,
    "aborting a room stream cancels its reader",
  );
  let alreadyAbortedCancelled = false;
  const alreadyAborted = new AbortController();
  alreadyAborted.abort();
  await consumeRoomStream(
    new ReadableStream({
      cancel() {
        alreadyAbortedCancelled = true;
      },
    }),
    () => assert.fail("an aborted stream cannot yield a snapshot"),
    alreadyAborted.signal,
  );
  assert.equal(alreadyAbortedCancelled, true);
  let malformedCancelled = false;
  const malformedBody = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("{invalid}\n"));
    },
    cancel() {
      malformedCancelled = true;
    },
  });
  await assert.rejects(
    consumeRoomStream(
      malformedBody,
      () => assert.fail("a malformed room frame cannot yield a snapshot"),
      new AbortController().signal,
    ),
  );
  assert.equal(
    malformedCancelled,
    true,
    "parser errors cancel the response reader",
  );

  const winnerSeats = [
    seat("leader", "leader-token"),
    seat("filler", "filler-token"),
  ];
  const winnerPuzzle = [...solution];
  winnerPuzzle[40] = 0;
  const winnerRoom = {
    ...shared,
    puzzle: winnerPuzzle,
    sharedBoard: [...winnerPuzzle],
    seats: winnerSeats,
    winner: null,
  };
  winnerSeats[0].board = [...winnerPuzzle];
  winnerSeats[1].board = [...winnerPuzzle];
  winnerSeats[0].score = 500;
  applyMove(winnerRoom, winnerSeats[1].token, 40, solution[40]);
  assert.equal(
    winnerRoom.winner,
    winnerSeats[0].id,
    "shared winner is the highest scorer, even if someone else fills the last square",
  );

  const drawSeats = [seat("first", "one"), seat("second", "two")];
  const drawRoom = {
    ...shared,
    puzzle: [...solution],
    sharedBoard: [...solution],
    seats: drawSeats,
    winner: null,
  };
  drawRoom.puzzle[40] = 0;
  drawRoom.sharedBoard[40] = 0;
  drawSeats[0].board = [...drawRoom.puzzle];
  drawSeats[1].board = [...drawRoom.puzzle];
  drawSeats[0].score = scoreFor(
    drawRoom.difficulty,
    candidatesFor(drawRoom.sharedBoard, 40).length,
  );
  applyMove(drawRoom, drawSeats[1].token, 40, solution[40]);
  assert.equal(drawRoom.winner, "draw", "equal shared scores finish as a draw");

  const raceSeats = [seat("first", "one"), seat("second", "two")];
  const race = {
    ...shared,
    mode: "race",
    puzzle,
    sharedBoard: [...puzzle],
    seats: raceSeats,
    winner: null,
  };
  raceSeats[1].notes[40] = [2, 3];
  applyMove(race, raceSeats[0].token, 40, solution[40]);
  assert.equal(raceSeats[0].board[40], solution[40]);
  assert.equal(raceSeats[1].board[40], 0, "race boards update independently");
  assert.equal(raceSeats[1].score, 0);
  assert.deepEqual(
    raceSeats[1].notes[40],
    [2, 3],
    "race moves preserve opponent notes",
  );

  const lobby = {
    ...shared,
    started: false,
    startedAt: null,
    seats: [seat("host", "host")],
    winner: null,
  };
  const legacyHost = lobby.seats[0];
  const takenCharacterSeat = { ...seat("guest", "guest"), character: "sam" };
  assert.throws(
    () => addSeat(lobby, takenCharacterSeat),
    /CHARACTER_TAKEN/,
    "a duplicate character is rejected",
  );
  assert.equal(
    lobby.seats.length,
    1,
    "a rejected guest does not change the roster",
  );
  assert.equal(lobby.started, false, "a rejected guest does not start the room");
  assert.equal(
    legacyHost.character,
    undefined,
    "a rejected seat leaves legacy data untouched",
  );
  assert.throws(
    () => updateNotes(lobby, legacyHost.token, 40, [3]),
    /INVALID_MOVE/,
    "notes cannot be saved before the room starts",
  );
  assert.deepEqual(legacyHost.notes, {});
  const guest = { ...seat("guest", "guest"), character: "tish" };
  addSeat(lobby, guest);
  assert.equal(lobby.started, true, "a second seat starts the room");
  assert.ok(lobby.startedAt);
  assert.equal(
    characterOrDefault(legacyHost.character),
    "sam",
    "legacy host characters default to Sam",
  );
  assert.equal(
    guest.character,
    "tish",
    "the second player keeps the distinct character",
  );
  assert.throws(
    () => addSeat(lobby, seat("third", "third")),
    /ROOM_FULL/,
    "room remains capped at two seats",
  );
  removeSeat(race, raceSeats[1].token);
  assert.equal(race.seats.length, 2, "a started room keeps its locked roster");
  assert.equal(raceSeats[1].active, false);
  assert.throws(
    () => applyMove(race, raceSeats[1].token, 41, solution[41]),
    /UNAUTHORIZED/,
    "a player cannot keep moving after leaving",
  );
  console.log("Sudoku generation and room transitions passed.");
} finally {
  await vite.close();
}
