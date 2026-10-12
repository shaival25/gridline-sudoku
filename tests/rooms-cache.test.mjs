import assert from "node:assert/strict";
import { createServer } from "vite";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";

const dialect = new SQLiteSyncDialect();
const state = {
  code: "ABC123",
  mode: "shared",
  difficulty: "easy",
  puzzle: Array(81).fill(0),
  solution: Array(81).fill(1),
  sharedBoard: Array(81).fill(0),
  seats: [
    {
      id: "seat",
      token: "token",
      name: "Player",
      score: 0,
      mistakes: 0,
      board: Array(81).fill(0),
      notes: {},
      activity: [],
      active: true,
    },
  ],
  started: false,
  startedAt: null,
  winner: null,
  createdAt: Date.now(),
};
let row = { state: JSON.stringify(state), version: 0 };
let reads = 0;
let pausedRead;

globalThis.__mockRoomDb = {
  select() {
    return {
      from() {
        return {
          where(condition) {
            const query = dialect.sqlToQuery(condition);
            return {
              async get() {
                reads += 1;
                const snapshot =
                  query.params[0] === state.code ? structuredClone(row) : null;
                const pause = pausedRead;
                pausedRead = undefined;
                if (pause) await pause;
                return snapshot;
              },
            };
          },
        };
      },
    };
  },
  update() {
    return {
      set(values) {
        return {
          where(condition) {
            const query = dialect.sqlToQuery(condition);
            return {
              async run() {
                const [code, expectedVersion] = query.params;
                if (code !== state.code || expectedVersion !== row.version)
                  return { meta: { changes: 0 } };
                row = { state: values.state, version: values.version };
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    };
  },
};

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  plugins: [
    {
      name: "mock-room-db",
      enforce: "pre",
      resolveId(source) {
        return source === "virtual:mock-room-db"
          ? "\0virtual:mock-room-db"
          : null;
      },
      load(id) {
        return id === "virtual:mock-room-db" ||
          id === "\0virtual:mock-room-db"
          ? "export function getDb() { return globalThis.__mockRoomDb; }"
          : null;
      },
    },
  ],
  resolve: {
    alias: [
      { find: /^@\/db$/, replacement: "virtual:mock-room-db" },
      { find: "@", replacement: process.cwd() },
    ],
  },
});

try {
  const { getPublicRoom, updateRoom } = await vite.ssrLoadModule("/lib/rooms.ts");
  await getPublicRoom(state.code, "token");
  assert.equal(reads, 1, "a public database read warms the mutation cache");

  const first = await updateRoom(state.code, (room) => ({
    room,
    result: undefined,
  }));
  assert.equal(reads, 1, "a warm first mutation skips its prewrite read");
  first.room.started = true;
  await updateRoom(state.code, (room) => {
    assert.equal(
      room.started,
      false,
      "returned room mutation cannot poison the cache",
    );
    return { room, result: undefined };
  });
  assert.equal(reads, 1);

  let waiting = 0;
  let release;
  const bothReady = new Promise((resolve) => {
    release = resolve;
  });
  const concurrentChange = (label) =>
    updateRoom(state.code, async (room) => {
      waiting += 1;
      if (waiting === 2) release();
      await bothReady;
      room.seats[0].activity.push(label);
      return { room, result: undefined };
    });
  await Promise.all([concurrentChange("one"), concurrentChange("two")]);
  assert.deepEqual(
    JSON.parse(row.state).seats[0].activity.sort(),
    ["one", "two"],
  );
  assert.equal(reads, 2, "one CAS conflict reloads D1 before retrying");

  let releaseStaleRead;
  pausedRead = new Promise((resolve) => {
    releaseStaleRead = resolve;
  });
  const staleRead = getPublicRoom(state.code, "token");
  await new Promise((resolve) => setTimeout(resolve, 0));
  const external = JSON.parse(row.state);
  external.started = true;
  row = { state: JSON.stringify(external), version: row.version + 1 };
  await updateRoom(state.code, (room) => {
    room.winner = "fresh-write";
    return { room, result: undefined };
  });
  releaseStaleRead();
  await staleRead;
  const readsBeforeWarmMutation = reads;
  await updateRoom(state.code, (room) => {
    assert.equal(
      room.started,
      true,
      "an older read cannot replace a newer cached version",
    );
    return { room, result: undefined };
  });
  assert.equal(reads, readsBeforeWarmMutation);

  external.started = false;
  row = { state: JSON.stringify(external), version: row.version + 1 };
  await updateRoom(state.code, (room) => {
    if (room.started) throw new Error("STALE_STARTED_STATE");
    room.started = true;
    return { room, result: undefined };
  });
  assert.equal(
    JSON.parse(row.state).started,
    true,
    "cached validation errors retry fresh D1 state",
  );

  await new Promise((resolve) => setTimeout(resolve, 510));
  const readsBeforeExpiry = reads;
  await updateRoom(state.code, (room) => ({ room, result: undefined }));
  assert.equal(reads, readsBeforeExpiry + 1, "expired cache entries fall back to D1");
  console.log("Room mutation cache behavior passed.");
} finally {
  delete globalThis.__mockRoomDb;
  await vite.close();
}
