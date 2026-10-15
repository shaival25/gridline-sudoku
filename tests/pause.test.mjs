import assert from 'node:assert/strict';
import { createServer } from 'vite';
const vite = await createServer({ configFile: false, cacheDir: '/tmp/gridline-pause-vite', server: { middlewareMode: true, hmr: false }, resolve: { alias: { '@': process.cwd() } } });
try {
  const state = await vite.ssrLoadModule('/lib/room-state.ts');
  const { visibleRoom } = await vite.ssrLoadModule('/lib/room-input.ts');
  const puzzle = [...'530070000600195000098000060800060003400803001700020006060000280000419005000080079'].map(Number);
  const solution = [...'534678912672195348198342567859761423426853791713924856961537284287419635345286179'].map(Number);
  const makeRoom = (mode) => ({ code: 'ABC123', mode, difficulty: 'easy', puzzle, solution, sharedBoard: [...puzzle], seats: ['one','two'].map((id) => ({ id, token: id, name: id, active: true, board: [...puzzle], score: 0, mistakes: 0, notes: {}, activity: [], presence: { session: id, sequence: 0, focused: true, lastSeenAt: 1000 } })), started: true, startedAt: 1000, createdAt: 1000, winner: null, clock: { elapsedMs: 0, runningSince: 1000 } });
  for (const mode of ['shared','race']) {
    const room = makeRoom(mode);
    const originalNow = Date.now;
    Date.now = () => 2000;
    try {
      // This currently fails: the server still exposes a board after a player blurs.
      room.seats[0].presence.focused = false;
      const snapshot = state.projectPublicRoom(room, room.code, 'two', 1);
      assert.equal(snapshot.paused, true, mode + ': either player blurring pauses both');
      assert.ok(snapshot.board.every(v => v === 0), 'paused projection redacts board');
      assert.ok(snapshot.puzzle.every(v => v === 0), 'paused projection redacts givens');
      assert.deepEqual(snapshot.notes, {});
      assert.throws(() => state.applyMove(room, 'two', 2, solution[2]), /GAME_PAUSED/);
      assert.throws(() => state.updateNotes(room, 'two', 2, [4]), /GAME_PAUSED/);
      assert.equal(room.seats[1].score, 0);
      assert.equal(room.seats[1].mistakes, 0);
      const visible = visibleRoom(snapshot, { moves: { 2: { value: 4, id: 1 } }, notes: { 2: { values: [4], id: 2 } } });
      assert.ok(visible.board.every(v => v === 0), 'optimistic input cannot reveal paused board');
      assert.deepEqual(visible.notes, {});
      state.updatePresence(room, 'one', 'one', 2, true, 3000);
      assert.equal(room.clock.runningSince, 3000, 'resume requires both focused');
      state.updatePresence(room, 'one', 'one', 1, false, 3100);
      assert.equal(room.seats[0].presence.focused, true, 'late blur cannot overwrite newer focus');
      state.updatePresence(room, 'one', 'stale-session', 100, false, 3200);
      assert.equal(room.seats[0].presence.focused, true, 'old tab cannot change new session');
      state.updatePresence(room, 'two', 'two', 2, false, 4000);
      assert.equal(room.clock.elapsedMs, 2000, 'both players share active elapsed time');
      state.updatePresence(room, 'one', 'one', 3, false, 4500);
      state.updatePresence(room, 'two', 'two', 3, true, 5000);
      assert.equal(room.clock.runningSince, null, 'one returning alone cannot resume');
      state.updatePresence(room, 'one', 'one', 4, true, 5500);
      assert.equal(room.clock.runningSince, 5500);
      state.syncRoomClock(room, 20000);
      assert.equal(room.clock.runningSince, null, 'missing heartbeat pauses disconnected seats');
      assert.equal(room.clock.elapsedMs, 7500, 'clock stops at earliest lease expiry, not late read');
      state.updatePresence(room, 'one', 'one', 5, true, 21000);
      assert.equal(room.clock.runningSince, null, 'reconnecting one player leaves both paused');
      state.updatePresence(room, 'two', 'two', 4, true, 22000);
      assert.equal(room.clock.runningSince, 22000, 'both reconnecting resumes');
      room.winner = 'two';
      state.syncRoomClock(room, 23000);
      assert.equal(room.clock.runningSince, null, 'completion freezes authoritative clock');
      const legacy = makeRoom(mode);
      delete legacy.clock;
      for (const seat of legacy.seats) delete seat.presence;
      state.syncRoomClock(legacy, 2000);
      assert.equal(legacy.clock.runningSince, null, 'existing rooms migrate safely paused');
      assert.equal(legacy.clock.elapsedMs, 1000, 'existing elapsed time preserved');
    } finally { Date.now = originalNow; }
  }
  for (const mode of ['shared', 'race']) {
    const room = makeRoom(mode);
    state.updatePresence(room, 'one', 'one', 1, false, 2000);
    for (let now = 4000; now <= 62000; now += 2000)
      state.updatePresence(room, 'two', 'two', now, true, now);
    assert.equal(room.winner, null, 'exactly 60 seconds is not more than a minute');
    state.syncRoomClock(room, 62001);
    assert.equal(room.winner, 'two', mode + ': present opponent wins after a minute');
    assert.equal(room.winnerReason, 'forfeit');
    state.updatePresence(room, 'one', 'one', 3, true, 63000);
    assert.equal(room.winner, 'two', 'return cannot undo confirmed forfeit');
    const returned = makeRoom(mode);
    state.updatePresence(returned, 'one', 'one', 1, false, 2000);
    state.updatePresence(returned, 'two', 'two', 1, true, 59000);
    state.updatePresence(returned, 'one', 'one', 2, true, 60000);
    state.syncRoomClock(returned, 62001);
    assert.equal(returned.winner, null, 'return before deadline resets continuous absence');
    const both = makeRoom(mode);
    state.updatePresence(both, 'one', 'one', 1, false, 2000);
    state.updatePresence(both, 'two', 'two', 1, false, 3000);
    state.syncRoomClock(both, 100000);
    assert.equal(both.winner, null, 'both absent never grants an automatic win');
  }
  console.log('Shared/race pause, redaction, input guards, timing, reconnect, stale events and legacy migration passed.');
} finally { await vite.close(); }
