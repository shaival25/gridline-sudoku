"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleHelp,
  Copy,
  Eraser,
  Moon,
  Pause,
  Pencil,
  Share2,
  Sun,
  Swords,
  User,
  Users,
} from "lucide-react";
import {
  candidatesFor,
  generatePuzzle,
  scoreFor,
  type Board,
  type Difficulty,
  type Mode,
} from "@/lib/sudoku";
import type { PublicLobby, PublicRoom } from "@/lib/rooms";
import {
  consumeRoomStream,
  latestRoom,
  toggleNote,
  visibleRoom,
  type PendingRoomInputs,
} from "@/lib/room-input";
import { isCharacter, type Character } from "@/lib/characters";

type Feedback = { text: string; kind: "good" | "bad" | "plain" };
type Snapshot = { room: PublicRoom; token: string };
type Choice = "solo" | Mode;
type Pose = "idle" | "run" | "jump" | "fall" | "cheer" | "sad";
type Fx = {
  cell: number;
  kind: "good" | "bad";
  value: number;
  points: number;
  wave: number[];
  key: number;
};

const levels: { id: Difficulty; label: string }[] = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
  { id: "expert", label: "Expert" },
];
const choices: {
  id: Choice;
  label: string;
  blurb: string;
  Icon: typeof User;
}[] = [
  { id: "solo", label: "Solo", blurb: "Just you, the grid, and a cheering section.", Icon: User },
  { id: "shared", label: "Co-op", blurb: "One board for two. The first right answer claims the square.", Icon: Users },
  { id: "race", label: "Race", blurb: "Matching puzzles, separate boards. First to finish wins.", Icon: Swords },
];
const cast: Record<Character, { name: string; line: string }> = {
  sam: { name: "Sam", line: "Big brain. Sore loser." },
  tish: { name: "Tish", line: "Beauty with brains to match." },
};
const cheers = ["Nice one!", "Lovely.", "Sharp!", "That’s the one.", "Clean move."];
const oops = [
  "Not that one. No points lost.",
  "Close! Try another number.",
  "Hmm, not quite. Keep going.",
];
const unitNames = ["row", "column", "box"];
const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const confettiColors = ["var(--sam)", "var(--tish)", "var(--good)", "#ff7a59", "#3fa7ff"];
const starterPuzzle = [
  ..."530070000600195000098000060800060003400803001700020006060000280000419005000080079",
].map(Number);
const starterSolution = [
  ..."534678912672195348198342567859761423426853791713924856961537284287419635345286179",
].map(Number);

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const result = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Something went wrong.");
  return result;
}
const tokenKey = (code: string): string => "gridline-room-" + code;
const totalProgress = (puzzle: Board): number =>
  puzzle.filter((value) => value === 0).length;
const time = (seconds: number): string =>
  Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0") +
  ":" +
  (seconds % 60).toString().padStart(2, "0");
const pick = <T,>(items: T[]): T =>
  items[Math.floor(Math.random() * items.length)]!;
const boxOf = (index: number): number =>
  Math.floor(index / 27) * 3 + Math.floor((index % 9) / 3);
const unitsOf = (index: number): number[][] => {
  const row = Math.floor(index / 9),
    column = index % 9,
    corner = Math.floor(row / 3) * 27 + Math.floor(column / 3) * 3;
  return [
    digits.map((_, i) => row * 9 + i),
    digits.map((_, i) => i * 9 + column),
    digits.map((_, i) => corner + Math.floor(i / 3) * 9 + (i % 3)),
  ];
};
const misses = (count: number): string =>
  count + (count === 1 ? " miss" : " misses");
const percent = (part: number, whole: number): string =>
  Math.round((part / Math.max(1, whole)) * 100) + "%";

function Sprite({
  who,
  pose = "idle",
  className = "",
}: {
  who: Character;
  pose?: Pose;
  className?: string;
}) {
  return (
    <span
      key={pose}
      className={"sprite " + who + " pose-" + pose + " " + className}
      aria-hidden="true"
    />
  );
}

function Avatar({ who }: { who: Character }) {
  return <span className={"avatar " + who + " c-" + who} aria-hidden="true" />;
}

function Logo() {
  return (
    <svg className="logo" viewBox="0 0 24 24" aria-hidden="true">
      {digits.map((_, i) => (
        <rect
          key={i}
          x={(i % 3) * 8 + 1}
          y={Math.floor(i / 3) * 8 + 1}
          width="6"
          height="6"
          rx="1.8"
          className={i === 4 ? "lit" : undefined}
        />
      ))}
    </svg>
  );
}

// Hand-drawn strokes; pathLength=1 lets CSS "draw" each one in.
const doodles = {
  squiggle: ["0 0 120 16", ["M3 10c9-9 17 7 27 0s18-8 28 0 18 8 28 0 18-8 31-1"]],
  sparkle: ["0 0 24 24", ["M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10z"]],
  burst: ["0 0 24 24", ["M12 2v6", "M12 16v6", "M2 12h6", "M16 12h6", "M5 5l4 4", "M15 15l4 4", "M19 5l-4 4", "M9 15l-4 4"]],
  pencil: ["0 0 24 24", ["M4 20l1.2-4.6L16.5 4.1a2 2 0 0 1 2.9 0l.5.5a2 2 0 0 1 0 2.9L8.6 18.8z", "M14.5 6l3.5 3.5", "M5.2 15.4l3.4 3.4"]],
  grid: ["0 0 24 24", ["M9 3c-.5 6 .5 12-.5 18", "M15.5 3c.3 6-.6 12 .2 18", "M3 9c6-.6 12 .4 18-.4", "M3 15.3c6 .4 12-.5 18 .2"]],
  spiral: ["0 0 24 24", ["M12 12c1-1 2.5 0 2 1.5S11 16 9.5 14 9 9 12 8.5s6 1.5 6 5-3 6.5-6.5 6.5S4 17 4 12.5 7.5 4 12 4"]],
  arrow: ["0 0 60 60", ["M6 6c18-3 32 6 26 18-4 8-14 4-10-3 5-8 22-4 24 14 1 7-1 13-4 18", "M34 46l8 7 6-10"]],
  zigzag: ["0 0 48 12", ["M2 9l6-6 6 6 6-6 6 6 6-6 6 6 6-6"]],
} as const;

function Doodle({
  kind,
  className = "",
}: {
  kind: keyof typeof doodles;
  className?: string;
}) {
  const [viewBox, paths] = doodles[kind];
  return (
    <svg
      className={"doodle doodle-" + kind + " " + className}
      viewBox={viewBox}
      aria-hidden="true"
    >
      {paths.map((d) => (
        <path key={d} d={d} pathLength={1} />
      ))}
    </svg>
  );
}

/** Mounted only while a result is due; removal closes it without firing onClose. */
function ResultDialog({
  children,
  onDismiss,
}: {
  children: ReactNode;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet result"
      aria-labelledby="result-title"
      onClose={onDismiss}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      {children}
    </dialog>
  );
}

export default function Home() {
  const [choice, setChoice] = useState<Choice>("solo");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [character, setCharacter] = useState<Character | null>(null);
  const [name, setName] = useState("You");
  const [soloPuzzle, setSoloPuzzle] = useState<Board>(starterPuzzle);
  const [soloSolution, setSoloSolution] = useState<Board>(starterSolution);
  const [soloBoard, setSoloBoard] = useState<Board>(starterPuzzle);
  const [soloNotes, setSoloNotes] = useState<Record<number, number[]>>({});
  const [room, setRoom] = useState<PublicRoom | null>(null);
  const [roomGeneration, setRoomGeneration] = useState(0);
  const [pendingInputs, setPendingInputsState] = useState<PendingRoomInputs>({
    moves: {},
    notes: {},
  });
  const [code, setCode] = useState("");
  const [lobbyResult, setLobbyResult] = useState<{
    code: string;
    lobby?: PublicLobby;
    error?: string;
  } | null>(null);
  const [lobbyRetry, setLobbyRetry] = useState(0);
  const [token, setToken] = useState("");
  const [selected, setSelected] = useState(40);
  const [notesMode, setNotesMode] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({
    text: "Pick a square and let’s go.",
    kind: "plain",
  });
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(true);
  const [copied, setCopied] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [focused, setFocused] = useState(true);
  const [presenceConfirmed, setPresenceConfirmed] = useState(false);
  const [presenceSession, setPresenceSession] = useState("");
  const [serverNow, setServerNow] = useState(0);
  const focusedRef = useRef(true);
  const pauseRef = useRef(false);
  const presenceSequence = useRef(0);
  const roomReceivedAt = useRef(0);
  const soloClock = useRef({ elapsedMs: 0, runningSince: null as number | null });
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [soloScore, setSoloScore] = useState(0);
  const [soloMistakes, setSoloMistakes] = useState(0);
  const [fx, setFx] = useState<Fx | null>(null);
  const [reaction, setReaction] = useState<Pose | null>(null);
  const [closedFor, setClosedFor] = useState<string | number | null>(null);
  const roomRef = useRef(room);
  const pendingInputsRef = useRef(pendingInputs);
  const roomLifecycle = useRef(0);
  const roomCellQueues = useRef(new Map<number, Promise<void>>());
  const inputSequence = useRef(0);
  const ownedRoom = useRef<{ code: string; token: string } | null>(null);
  const helpRef = useRef<HTMLDialogElement>(null);
  const fxTimer = useRef(0);

  const visible = room ? visibleRoom(room, pendingInputs) : null;
  const board = visible?.board ?? soloBoard;
  const puzzle = room?.puzzle ?? soloPuzzle;
  const notes = visible?.notes ?? soloNotes;
  const self = room?.seats.find((seat) => seat.id === room.selfId);
  const opponent = room?.seats.find((seat) => seat.id !== room.selfId);
  const activeCharacter = self?.character ?? character ?? "sam";
  const playing = Boolean(room || startedAt);
  const waiting = Boolean(room && !room.started);
  const inviteCode = code.trim().toUpperCase();
  const validInvite = /^[A-Z0-9]{6}$/.test(inviteCode);
  const lobby = lobbyResult?.code === inviteCode ? lobbyResult.lobby : null;
  const lobbyLoading = validInvite && lobbyResult?.code !== inviteCode;
  const lobbyError =
    lobbyResult?.code === inviteCode ? lobbyResult.error : undefined;
  const canChooseCharacter = (value: Character): boolean => {
    if (!validInvite) return true;
    if (!lobby) return false;
    return (
      lobby.availableCharacters.includes(value) ||
      lobby.selfCharacter === value
    );
  };
  const finished = room ? Boolean(room.winner) : board.every(Boolean);
  const paused = playing && !waiting && !finished && (
    !focused || Boolean(room && (!online || !presenceConfirmed || room.paused ||
      room.presenceSession !== presenceSession ||
      serverNow - room.serverNow >= 6000))
  );
  pauseRef.current = paused;
  const forfeitSeconds = room?.forfeitAt
    ? Math.max(0, Math.ceil((room.forfeitAt - serverNow) / 1000)) : null;
  const won = room
    ? room.winner === room.selfId || room.winner === "draw"
    : finished;
  const level = room?.difficulty ?? difficulty;
  const score = self?.score ?? soloScore;
  const mistakes = self?.mistakes ?? soloMistakes;
  const toFill = totalProgress(puzzle);
  const gameKey = room?.code ?? startedAt;
  const remaining = useMemo(
    () => digits.map((digit) => 9 - board.filter((v) => v === digit).length),
    [board],
  );
  let pose: Pose =
    reaction ?? (room?.mode === "race" && room.started ? "run" : "idle");
  if (finished && playing)
    pose = room?.winner === "draw" ? "cheer" : won ? "jump" : "sad";

  let resultTitle = "Puzzle solved!";
  let resultLine = "A " + level + " grid, done in " + time(elapsed) + ".";
  if (room?.winnerReason === "forfeit") {
    resultTitle = won ? "You won by forfeit" : "Game forfeited";
    resultLine = (won ? (opponent?.name ?? "Your friend") : "You") + " stayed away for more than a minute.";
  } else if (room?.winner === "draw") {
    resultTitle = "Dead heat!";
    resultLine = "Same score. Shared glory.";
  } else if (room && room.winner === room.selfId) {
    resultTitle = room?.mode === "race" ? "You won the race!" : "You topped the board!";
    resultLine = "Good game, " + (self?.name ?? "you") + ".";
  } else if (room?.winner) {
    resultTitle =
      (opponent?.name ?? "Your friend") +
      (room.mode === "race" ? " finished first" : " edged it");
    resultLine = "So close. Fancy another?";
  }

  const acceptRoom = useCallback((snapshot: PublicRoom): void => {
    const accepted = latestRoom(roomRef.current, snapshot);
    if (accepted !== roomRef.current) {
      roomReceivedAt.current = performance.now();
      setServerNow(accepted.serverNow);
    }
    roomRef.current = accepted;
    setRoom(accepted);
  }, []);

  const clearRoomInputs = (): void => {
    roomLifecycle.current += 1;
    setRoomGeneration(roomLifecycle.current);
    roomCellQueues.current.clear();
    const empty = { moves: {}, notes: {} };
    pendingInputsRef.current = empty;
    setPendingInputsState(empty);
  };

  const pulse = useCallback((next: Fx, nextPose: Pose): void => {
    setFx(next);
    setReaction(nextPose);
    window.clearTimeout(fxTimer.current);
    fxTimer.current = window.setTimeout(() => {
      setFx(null);
      setReaction(null);
    }, 1600);
  }, []);
  useEffect(() => () => window.clearTimeout(fxTimer.current), []);

  const celebrate = useCallback(
    (next: Board, index: number, value: number, points: number): void => {
      const done = unitsOf(index)
        .map((cells, kind) => ({ cells, kind }))
        .filter(({ cells }) => cells.every((cell) => next[cell]));
      const label = new Intl.ListFormat("en").format(
        done.map(({ kind }) => unitNames[kind]!),
      );
      setFeedback({
        text:
          (label
            ? label[0]!.toUpperCase() + label.slice(1) + " complete!"
            : pick(cheers)) +
          " +" +
          points,
        kind: "good",
      });
      pulse(
        {
          cell: index,
          kind: "good",
          value,
          points,
          wave: [...new Set(done.flatMap(({ cells }) => cells))],
          key: Date.now(),
        },
        "cheer",
      );
    },
    [pulse],
  );
  const fumble = useCallback(
    (index: number, value: number): void => {
      setFeedback({ text: pick(oops), kind: "bad" });
      pulse(
        { cell: index, kind: "bad", value, points: 0, wave: [], key: Date.now() },
        "fall",
      );
    },
    [pulse],
  );

  useEffect(() => {
    if (!startedAt || finished) return;
    const tick = (): void => {
      const current = roomRef.current;
      if (current) {
        const now = current.serverNow + Math.max(0, performance.now() - roomReceivedAt.current);
        setServerNow(now);
        const activeMs = current.clock.runningSince === null ? 0 :
          Math.max(0, Math.min(now, current.serverNow + 6000) - current.clock.runningSince);
        setElapsed(Math.floor((current.clock.elapsedMs + activeMs) / 1000));
      } else {
        const clock = soloClock.current;
        const activeMs = clock.runningSince === null ? 0 : performance.now() - clock.runningSince;
        setElapsed(Math.floor((clock.elapsedMs + activeMs) / 1000));
      }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [finished, startedAt]);

  useEffect(() => {
    const roomCode = room?.code;
    let cancelled = false;
    const send = async (isFocused: boolean): Promise<void> => {
      if (!roomCode || !token || !presenceSession) return;
      const sequence = ++presenceSequence.current;
      try {
        const result = await request<{ room: PublicRoom }>("/api/rooms/" + roomCode + "/presence", {
          method: "POST", keepalive: true,
          body: JSON.stringify({ token, session: presenceSession, sequence, focused: isFocused }),
        });
        if (cancelled) return;
        acceptRoom(result.room);
        // A delayed response cannot unlock a board after a later blur.
        if (sequence === presenceSequence.current) {
          setPresenceConfirmed(isFocused && focusedRef.current && result.room.presenceSession === presenceSession);
          setOnline(true);
        }
      } catch {
        if (!cancelled && sequence === presenceSequence.current) {
          setPresenceConfirmed(false);
          setOnline(false);
        }
      }
    };
    const updateFocus = (next: boolean): void => {
      const clock = soloClock.current;
      if (!roomRef.current) {
        if (!next && clock.runningSince !== null) {
          clock.elapsedMs += performance.now() - clock.runningSince;
          clock.runningSince = null;
          setElapsed(Math.floor(clock.elapsedMs / 1000));
        } else if (next && clock.runningSince === null) clock.runningSince = performance.now();
      }
      focusedRef.current = next;
      setFocused(next);
      setPresenceConfirmed(false);
      void send(next && navigator.onLine);
    };
    const currentFocus = (): boolean => document.visibilityState === "visible" && document.hasFocus();
    const blur = (): void => updateFocus(false);
    const focus = (): void => updateFocus(currentFocus());
    const offline = (): void => { setOnline(false); updateFocus(false); };
    const heartbeat = (): void => {
      if (focusedRef.current && currentFocus()) void send(navigator.onLine);
    };
    focus();
    window.addEventListener("blur", blur);
    window.addEventListener("focus", focus);
    window.addEventListener("pagehide", blur);
    window.addEventListener("pageshow", focus);
    window.addEventListener("offline", offline);
    window.addEventListener("online", focus);
    document.addEventListener("visibilitychange", focus);
    const timer = window.setInterval(heartbeat, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("blur", blur);
      window.removeEventListener("focus", focus);
      window.removeEventListener("pagehide", blur);
      window.removeEventListener("pageshow", focus);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [acceptRoom, room?.code, token, presenceSession]);

  useEffect(() => {
    const roomCode = room?.code;
    if (!roomCode || !token) return;
    let cancelled = false;
    let streamAbort: AbortController | null = null;
    const generation = roomGeneration;
    const active = (): boolean =>
      !cancelled && generation === roomLifecycle.current;
    const sync = (snapshot: PublicRoom): void => {
      if (!active()) return;
      if (!roomRef.current?.started && snapshot.started)
        setFeedback({ text: "Your friend is here. Let’s play!", kind: "good" });
      acceptRoom(snapshot);
      if (snapshot.startedAt) setStartedAt((old) => old ?? snapshot.startedAt);
    };
    const poll = async (): Promise<void> => {
      try {
        const fresh = await request<{ room: PublicRoom }>(
          "/api/rooms/" + roomCode,
          {
            cache: "no-store",
            headers: { authorization: "Bearer " + token },
          },
        );
        sync(fresh.room);
        if (active()) setOnline(true);
      } catch {
        if (active()) setOnline(false);
      }
    };
    const wait = (delay: number): Promise<void> =>
      new Promise((resolve) => window.setTimeout(resolve, delay));
    const connect = async (): Promise<void> => {
      let retry = 250;
      while (active()) {
        const abort = new AbortController();
        streamAbort = abort;
        try {
          const response = await fetch(
            "/api/rooms/" + roomCode + "/stream",
            {
              cache: "no-store",
              headers: { authorization: "Bearer " + token },
              signal: abort.signal,
            },
          );
          if (!active()) return;
          if (!response.ok || !response.body)
            throw new Error("Room stream unavailable.");
          setOnline(true);
          await consumeRoomStream(response.body, sync, abort.signal);
          retry = 250;
        } catch {
          if (!active()) return;
          setOnline(false);
          await poll();
          const retryAt = Date.now() + retry;
          while (active() && Date.now() < retryAt) {
            await wait(Math.min(250, retryAt - Date.now()));
            await poll();
          }
          retry = Math.min(retry * 2, 1000);
        } finally {
          abort.abort();
        }
      }
    };
    void connect();
    return () => {
      cancelled = true;
      streamAbort?.abort();
    };
  }, [acceptRoom, room?.code, roomGeneration, token]);

  useEffect(() => {
    if (playing || !validInvite) return;
    let cancelled = false;
    let timer = 0;
    const poll = async (): Promise<void> => {
      try {
        const savedToken = localStorage.getItem(tokenKey(inviteCode));
        const result = await request<PublicLobby>(
          "/api/rooms/" + inviteCode + "/lobby",
          {
            cache: "no-store",
            headers: savedToken
              ? { authorization: "Bearer " + savedToken }
              : undefined,
          },
        );
        if (cancelled) return;
        setLobbyResult({ code: inviteCode, lobby: result });
        setCharacter((current) => {
          let next = current;
          if (
            !next ||
            (!result.availableCharacters.includes(next) &&
              result.selfCharacter !== next)
          )
            next = result.selfCharacter ?? result.availableCharacters[0] ?? null;
          if (next) localStorage.setItem("gridline-character", next);
          else localStorage.removeItem("gridline-character");
          return next;
        });
        timer = window.setTimeout(() => void poll(), 1200);
      } catch (error) {
        if (cancelled) return;
        setLobbyResult({
          code: inviteCode,
          error:
            error instanceof Error ? error.message : "Couldn’t load the invite.",
        });
      }
    };
    void poll();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [inviteCode, lobbyRetry, playing, validInvite]);

  const saveName = (value: string): void => {
    const clean = value.slice(0, 20);
    setName(clean);
    localStorage.setItem("gridline-name", clean);
  };
  const pickCharacter = (value: Character): void => {
    if (!canChooseCharacter(value)) return;
    setCharacter(value);
    localStorage.setItem("gridline-character", value);
  };
  const loadRoom = useCallback((snapshot: Snapshot): void => {
    clearRoomInputs();
    roomRef.current = snapshot.room;
    roomReceivedAt.current = performance.now();
    setServerNow(snapshot.room.serverNow);
    setPresenceSession(snapshot.room.presenceSession);
    setPresenceConfirmed(false);
    presenceSequence.current = 0;
    setRoom(snapshot.room);
    const joinedSeat = snapshot.room.seats.find(
      (seat) => seat.id === snapshot.room.selfId,
    );
    if (joinedSeat && isCharacter(joinedSeat.character)) {
      setCharacter(joinedSeat.character);
      localStorage.setItem("gridline-character", joinedSeat.character);
    }
    setToken(snapshot.token);
    setCode(snapshot.room.code);
    ownedRoom.current = { code: snapshot.room.code, token: snapshot.token };
    localStorage.setItem(tokenKey(snapshot.room.code), snapshot.token);
    setSelected(40);
    setStartedAt(snapshot.room.startedAt);
    setElapsed(
      snapshot.room.startedAt
        ? Math.floor((snapshot.room.clock.elapsedMs + (snapshot.room.clock.runningSince === null ? 0 : snapshot.room.serverNow - snapshot.room.clock.runningSince)) / 1000)
        : 0,
    );
    setFeedback({
      text: snapshot.room.started
        ? "Your friend is here. Let’s play!"
        : "Send the invite. I’ll wait here with you.",
      kind: "plain",
    });
    window.history.replaceState({}, "", "?room=" + snapshot.room.code);
  }, []);
  const join = useCallback(
    async (
      inviteCode: string,
      playerName: string,
      playerCharacter: Character,
    ): Promise<void> => {
      setBusy(true);
      try {
        const savedToken =
          localStorage.getItem(tokenKey(inviteCode)) || undefined;
        const snapshot = await request<Snapshot>(
          "/api/rooms/" + inviteCode + "/join",
          {
            method: "POST",
            body: JSON.stringify({
              name: playerName,
              character: playerCharacter,
              token: savedToken,
            }),
          },
        );
        loadRoom(snapshot);
      } catch (error) {
        setFeedback({
          text:
            error instanceof Error ? error.message : "Couldn’t join that room.",
          kind: "bad",
        });
      } finally {
        setBusy(false);
      }
    },
    [loadRoom],
  );

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const savedName = localStorage.getItem("gridline-name");
      if (savedName) setName(savedName);
      const savedCharacter = localStorage.getItem("gridline-character");
      if (isCharacter(savedCharacter)) setCharacter(savedCharacter);
      const savedTheme = localStorage.getItem("gridline-theme");
      setDark(
        savedTheme
          ? savedTheme === "dark"
          : window.matchMedia("(prefers-color-scheme: dark)").matches,
      );
      const invite = new URLSearchParams(window.location.search).get("room");
      if (invite) setCode(invite.toUpperCase());
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const createRoom = async (mode: Mode): Promise<void> => {
    if (!character) return;
    setBusy(true);
    try {
      const snapshot = await request<Snapshot>("/api/rooms", {
        method: "POST",
        body: JSON.stringify({
          action: "create",
          mode,
          difficulty,
          name,
          character,
        }),
      });
      loadRoom(snapshot);
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : "Couldn’t make a room.",
        kind: "bad",
      });
    } finally {
      setBusy(false);
    }
  };
  const startSolo = (): void => {
    if (!character) return;
    clearRoomInputs();
    const generated = generatePuzzle(difficulty);
    setRoom(null);
    roomRef.current = null;
    setToken("");
    ownedRoom.current = null;
    setCode("");
    setLobbyResult(null);
    setSoloPuzzle(generated.puzzle);
    setSoloSolution(generated.solution);
    setSoloBoard(generated.puzzle);
    setSoloNotes({});
    setSoloScore(0);
    setSoloMistakes(0);
    setElapsed(0);
    soloClock.current = { elapsedMs: 0, runningSince: focusedRef.current ? performance.now() : null };
    setStartedAt(Date.now());
    setSelected(40);
    setFx(null);
    setReaction(null);
    window.history.replaceState({}, "", window.location.pathname);
    setFeedback({
      text: "A fresh " + difficulty + " puzzle. Take your time.",
      kind: "plain",
    });
  };
  const leaveGame = async (): Promise<void> => {
    const current = ownedRoom.current;
    clearRoomInputs();
    setRoom(null);
    roomRef.current = null;
    setToken("");
    ownedRoom.current = null;
    setStartedAt(null);
    setElapsed(0);
    setCode("");
    setLobbyResult(null);
    window.history.replaceState({}, "", window.location.pathname);
    if (current) {
      try {
        await request("/api/rooms/" + current.code + "/leave", {
          method: "POST",
          body: JSON.stringify({ token: current.token }),
        });
      } catch {
        /* A disconnected player can still leave the game locally. */
      }
      localStorage.removeItem(tokenKey(current.code));
    }
  };
  const leaveInvite = (): void => {
    setCode("");
    setLobbyResult(null);
    window.history.replaceState({}, "", window.location.pathname);
  };

  const move = useCallback(
    async (value: number, erase = false): Promise<void> => {
      const current = roomRef.current;
      const currentBoard = current?.board ?? soloBoard;
      const currentPuzzle = current?.puzzle ?? soloPuzzle;
      if (
        !playing ||
        pauseRef.current || !focusedRef.current ||
        (typeof document !== "undefined" && (!document.hasFocus() || document.visibilityState !== "visible")) ||
        selected < 0 ||
        selected >= 81 ||
        currentPuzzle[selected] ||
        currentBoard[selected] ||
        (current && (!current.started || current.winner)) ||
        (!current && currentBoard.every(Boolean))
      )
        return;
      const setPending = (next: PendingRoomInputs): void => {
        pendingInputsRef.current = next;
        setPendingInputsState(next);
      };
      const clearPending = <K extends keyof PendingRoomInputs,>(
        kind: K,
        id: number,
      ): void => {
        const entries = pendingInputsRef.current[kind];
        if (entries[selected]?.id !== id) return;
        const next = { ...entries };
        delete next[selected];
        setPending({ ...pendingInputsRef.current, [kind]: next });
      };
      const queue = (index: number, save: () => Promise<void>): Promise<void> => {
        const previous = roomCellQueues.current.get(index) ?? Promise.resolve();
        const queued = previous.then(save, save);
        const settled = queued.then(() => undefined, () => undefined);
        roomCellQueues.current.set(index, settled);
        void settled.then(() => {
          if (roomCellQueues.current.get(index) === settled)
            roomCellQueues.current.delete(index);
        });
        return queued;
      };
      if (current && pendingInputsRef.current.moves[selected]) return;
      if (current && (erase || notesMode)) {
        const existing =
          pendingInputsRef.current.notes[selected]?.values ??
          current.notes[selected] ??
          [];
        const values = erase ? [] : toggleNote(existing, value);
        const generation = roomLifecycle.current;
        const id = ++inputSequence.current;
        setPending({
          ...pendingInputsRef.current,
          notes: {
            ...pendingInputsRef.current.notes,
            [selected]: { values, id },
          },
        });
        void queue(selected, async () => {
          if (generation !== roomLifecycle.current) return;
          if (pauseRef.current) { clearPending("notes", id); return; }
          try {
            const saved = await request<{ room: PublicRoom }>(
              "/api/rooms/" + current.code + "/notes",
              {
                method: "POST",
                body: JSON.stringify({ token, index: selected, values }),
              },
            );
            if (generation !== roomLifecycle.current) return;
            acceptRoom(saved.room);
            clearPending("notes", id);
            setOnline(true);
          } catch {
            if (generation !== roomLifecycle.current) return;
            clearPending("notes", id);
            setOnline(false);
          }
        });
        return;
      }
      if (erase) {
        setSoloNotes((old) => ({ ...old, [selected]: [] }));
        return;
      }
      if (notesMode) {
        setSoloNotes((old) => ({
          ...old,
          [selected]: toggleNote(old[selected] ?? [], value),
        }));
        return;
      }
      if (current) {
        const generation = roomLifecycle.current;
        const id = ++inputSequence.current;
        setPending({
          ...pendingInputsRef.current,
          moves: {
            ...pendingInputsRef.current.moves,
            [selected]: { value, id },
          },
        });
        const save = async (): Promise<void> => {
          if (generation !== roomLifecycle.current) return;
          const latest = roomRef.current;
          if (pauseRef.current || !latest || latest.code !== current.code || latest.paused || latest.board[selected]) {
            clearPending("moves", id);
            return;
          }
          try {
            const updated = await request<{
              room: PublicRoom;
              outcome: "correct" | "incorrect" | "occupied";
              points: number;
            }>(
              "/api/rooms/" + current.code + "/move",
              {
                method: "POST",
                body: JSON.stringify({ token, index: selected, value }),
              },
            );
            if (generation !== roomLifecycle.current) return;
            acceptRoom(updated.room);
            clearPending("moves", id);
            setOnline(true);
            if (updated.outcome === "incorrect")
              fumble(selected, value);
            else if (updated.outcome === "correct" && updated.points > 0)
              celebrate(updated.room.board, selected, value, updated.points);
          } catch {
            if (generation !== roomLifecycle.current) return;
            clearPending("moves", id);
            setOnline(false);
            setFeedback({
              text: "That move couldn’t reach the room. Reconnecting…",
              kind: "bad",
            });
          }
        };
        await queue(selected, save);
      } else if (soloSolution[selected] === value) {
        const points = scoreFor(
          difficulty,
          candidatesFor(currentBoard, selected).length,
        );
        const next = currentBoard.map((number, index) =>
          index === selected ? value : number,
        );
        setSoloBoard(next);
        setSoloNotes((old) => ({ ...old, [selected]: [] }));
        setSoloScore((total) => total + points);
        celebrate(next, selected, value, points);
      } else {
        setSoloMistakes((count) => count + 1);
        fumble(selected, value);
      }
    },
    [
      difficulty,
      notesMode,
      selected,
      acceptRoom,
      celebrate,
      fumble,
      soloBoard,
      soloPuzzle,
      soloSolution,
      token,
      playing,
    ],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (
        !playing || pauseRef.current || !focusedRef.current ||
        (roomRef.current && !roomRef.current.started) ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.metaKey ||
        event.ctrlKey ||
        helpOpen
      )
        return;
      const delta: Record<string, [number, number]> = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      };
      const step = delta[event.key];
      if (step) {
        event.preventDefault();
        setSelected((cell) => {
          const row = (Math.floor(cell / 9) + step[0] + 9) % 9;
          return row * 9 + (((cell % 9) + step[1] + 9) % 9);
        });
      } else if (/^[1-9]$/.test(event.key)) {
        event.preventDefault();
        void move(Number(event.key));
      } else if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        void move(0, true);
      } else if (event.key.toLowerCase() === "n")
        setNotesMode((value) => !value);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [helpOpen, move, playing]);

  const inviteUrl = (): string =>
    window.location.origin + "/?room=" + (room?.code ?? code);
  const copyInvite = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(inviteUrl());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setFeedback({
        text: "Copy didn’t work here. Copy the address bar link instead.",
        kind: "bad",
      });
    }
  };
  const shareInvite = async (): Promise<void> => {
    try {
      await navigator.share({ title: "Join my Gridline game", url: inviteUrl() });
    } catch {
      /* Dismissing the share sheet is not an error worth showing. */
    }
  };
  const toggleTheme = (): void => {
    const next = !dark;
    setDark(next);
    localStorage.setItem("gridline-theme", next ? "dark" : "light");
  };
  const openHelp = (): void => {
    helpRef.current?.showModal();
    setHelpOpen(true);
  };
  const newGame = (): void => {
    if (room) void leaveGame();
    setStartedAt(null);
    setElapsed(0);
    setSoloBoard(starterPuzzle);
    setSoloPuzzle(starterPuzzle);
    setSoloNotes({});
    setCode("");
    setLobbyResult(null);
    setFeedback({ text: "Pick a square and let’s go.", kind: "plain" });
  };
  const launch = (): void => {
    if (choice === "solo") startSolo();
    else void createRoom(choice);
  };

  const selRow = Math.floor(selected / 9),
    selColumn = selected % 9,
    selBox = boxOf(selected);
  const renderCell = (index: number) => {
    const value = board[index] ?? 0;
    const given = puzzle[index] !== 0;
    const row = Math.floor(index / 9),
      column = index % 9;
    const isSelected = index === selected;
    const peer =
      !isSelected &&
      (row === selRow || column === selColumn || boxOf(index) === selBox);
    const selectedValue = board[selected] ?? 0;
    const matching = !isSelected && selectedValue !== 0 && value === selectedValue;
    const written = value ? [] : (notes[index] ?? []);
    // Hide notes the board has already ruled out.
    const live = written.length ? candidatesFor(board, index) : [];
    const shown = written.filter((note) => live.includes(note));
    const hit = fx?.cell === index;
    const wave = Boolean(fx?.wave.includes(index));
    return (
      <button
        key={index}
        className={
          "cell" +
          (given ? " given" : value ? " filled" : "") +
          (isSelected ? " sel" : "") +
          (peer ? " peer" : "") +
          (matching ? " match" : "") +
          (hit && fx?.kind === "bad" ? " miss" : "")
        }
        aria-label={
          "Row " +
          (row + 1) +
          ", column " +
          (column + 1) +
          (given ? ", given" : "") +
          (value ? ", " + value : ", empty") +
          (shown.length ? ", notes " + shown.join(", ") : "")
        }
        aria-pressed={isSelected}
        onClick={() => setSelected(index)}
        disabled={paused || Boolean(room?.winner)}
      >
        <span
          key={hit || wave ? fx!.key : "rest"}
          className={
            "face" +
            (hit ? " fx-" + fx!.kind : "") +
            (wave ? " fx-wave" : "")
          }
          style={
            wave
              ? ({
                  "--d":
                    (Math.abs(row - Math.floor(fx!.cell / 9)) +
                      Math.abs(column - (fx!.cell % 9))) *
                      45 +
                    "ms",
                } as CSSProperties)
              : undefined
          }
        >
          {value ? (
            value
          ) : hit && fx?.kind === "bad" ? (
            <span className="wrong-digit">{fx.value}</span>
          ) : shown.length ? (
            <span className="notes">
              {digits.map((digit) => (
                <i key={digit} className={digit === selectedValue && shown.includes(digit) ? "match" : undefined}>
                  {shown.includes(digit) ? digit : ""}
                </i>
              ))}
            </span>
          ) : null}
        </span>
        {hit && fx?.kind === "good" && (
          <span className="float">
            +{fx.points}
          </span>
        )}
      </button>
    );
  };

  const modeLabel = room
    ? room.mode === "shared"
      ? "Co-op"
      : "Race"
    : "Solo";
  const guest = !playing && validInvite;
  const host = lobby?.seats[0];
  const lobbyFull =
    lobby && !lobby.availableCharacters.length && !lobby.selfCharacter;
  const canShare = typeof navigator !== "undefined" && "share" in navigator;

  return (
    <main className={"app " + activeCharacter + (dark ? " dark" : "")}>
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Gridline home">
          <Logo />
          gridline
        </Link>
        <nav className="top-actions">
          {playing && (
            <button className="btn ghost sm" onClick={() => void newGame()}>
              <ArrowLeft size={16} />
              {room ? "Leave room" : "Lobby"}
            </button>
          )}
          <button className="icon-btn" onClick={openHelp} aria-label="How to play">
            <CircleHelp size={19} />
          </button>
          <button
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
          >
            {dark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </nav>
      </header>

      {!playing ? (
        <div className="lobby">
          <section className="intro">
            <p className="kicker">Sudoku for one or two</p>
            <h1>
              Who’s solving
              <br />{" "}
              <span className="scribbled">
                today?
                <Doodle kind="squiggle" className="under" />
              </span>
              <Doodle kind="sparkle" className="h1-star big" />
              <Doodle kind="sparkle" className="h1-star tiny" />
            </h1>
            <p className="lede">
              Pick a companion. They’ll cheer your good moves and take the
              tumble for the rest.
            </p>
            <span className="note pick-note" aria-hidden="true">
              pick your pal!
              <Doodle kind="arrow" />
            </span>
            <div className="cast" aria-label="Choose your character">
              {(["sam", "tish"] as const).map((who) => {
                const picked = character === who;
                const takenBy =
                  validInvite && lobby && !canChooseCharacter(who)
                    ? (lobby.seats.find((seat) => seat.character === who)
                        ?.name ?? "another player")
                    : null;
                return (
                  <button
                    key={who}
                    className={"cast-card c-" + who + (picked ? " picked" : "")}
                    onClick={() => pickCharacter(who)}
                    disabled={!canChooseCharacter(who)}
                    aria-pressed={picked}
                  >
                    <Sprite who={who} pose={picked ? "cheer" : "idle"} />
                    {picked && (
                      <>
                        <Doodle kind="sparkle" className="pop one" />
                        <Doodle kind="burst" className="pop two" />
                      </>
                    )}
                    <span className="cast-copy">
                      <b>{cast[who].name}</b>
                      <small>{takenBy ? "Taken by " + takenBy : cast[who].line}</small>
                    </span>
                    <span className="cast-check" aria-hidden="true">
                      <Check size={14} strokeWidth={3} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="panel setup" aria-label="Game setup">
            <Doodle kind="pencil" className="corner-doodle" />
            {guest ? (
              <div className="invite">
                <div className="invite-head">
                  <span className="kicker">You’re invited</span>
                  <span className="code-chip">{inviteCode}</span>
                  <button className="link" onClick={leaveInvite}>
                    Not this one?
                  </button>
                </div>
                {lobbyLoading && (
                  <p className="muted">
                    <span className="spinner" /> Finding the room…
                  </p>
                )}
                {lobbyError && (
                  <>
                    <p className="alert" role="alert">
                      {lobbyError}
                    </p>
                    <button
                      className="btn"
                      onClick={() => {
                        setLobbyResult(null);
                        setLobbyRetry((attempt) => attempt + 1);
                      }}
                    >
                      Try again
                    </button>
                  </>
                )}
                {lobby && (
                  <>
                    <div className="invite-room">
                      <div className="invite-seats">
                        {lobby.seats.map((seat) => (
                          <Avatar key={seat.name + seat.character} who={seat.character} />
                        ))}
                      </div>
                      <p>
                        <b>{host?.name ?? "A friend"}</b>{" "}
                        {lobby.selfCharacter ? "is in your room" : "invited you to"}{" "}
                        <b>{lobby.mode === "shared" ? "Co-op" : "a Race"}</b>
                        <span className="chip">{lobby.difficulty}</span>
                      </p>
                    </div>
                    {lobbyFull ? (
                      <p className="alert" role="alert">
                        This room is already full.
                      </p>
                    ) : (
                      <>
                        <label className="field">
                          <span className="field-label">Your name</span>
                          <input
                            maxLength={20}
                            value={name}
                            onChange={(event) => saveName(event.target.value)}
                            placeholder="What should we call you?"
                          />
                        </label>
                        {feedback.kind === "bad" && (
                          <p className="alert" role="alert">
                            {feedback.text}
                          </p>
                        )}
                        <button
                          className="btn primary big"
                          onClick={() => {
                            if (character) void join(inviteCode, name, character);
                          }}
                          disabled={busy || !character || !canChooseCharacter(character)}
                        >
                          {busy
                            ? "Joining…"
                            : character
                              ? (lobby.selfCharacter ? "Rejoin" : "Join") +
                                " as " +
                                cast[character].name
                              : "Pick a character"}
                          <ArrowRight size={18} />
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            ) : (
              <>
                <label className="field">
                  <span className="field-label">Your name</span>
                  <input
                    id="player-name"
                    maxLength={20}
                    value={name}
                    onChange={(event) => saveName(event.target.value)}
                    placeholder="What should we call you?"
                  />
                </label>
                <fieldset className="field">
                  <legend className="field-label">Game</legend>
                  <div className="modes">
                    {choices.map(({ id, label, Icon }) => (
                      <button
                        key={id}
                        className={"mode" + (choice === id ? " on" : "")}
                        onClick={() => setChoice(id)}
                        aria-pressed={choice === id}
                      >
                        <Icon size={20} />
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="hint">
                    {choices.find(({ id }) => id === choice)?.blurb}
                  </p>
                </fieldset>
                <fieldset className="field">
                  <legend className="field-label">Difficulty</legend>
                  <div className="levels">
                    {levels.map((item, rank) => (
                      <button
                        key={item.id}
                        className={"level" + (difficulty === item.id ? " on" : "")}
                        onClick={() => setDifficulty(item.id)}
                        aria-pressed={difficulty === item.id}
                      >
                        <span className="pips" aria-hidden="true">
                          {levels.map((_, pip) => (
                            <i key={pip} className={pip <= rank ? "lit" : undefined} />
                          ))}
                        </span>
                        {item.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
                {feedback.kind === "bad" && (
                  <p className="alert" role="alert">
                    {feedback.text}
                  </p>
                )}
                <button
                  className="btn primary big"
                  onClick={launch}
                  disabled={!character || busy}
                >
                  {!character
                    ? "Pick Sam or Tish first"
                    : busy
                      ? "Opening your room…"
                      : choice === "solo"
                        ? "Start puzzle"
                        : "Create " + (choice === "shared" ? "co-op" : "race") + " room"}
                  <ArrowRight size={18} />
                </button>
                <div className="join">
                  <label htmlFor="room-code">
                    Got an invite code?
                    <Doodle kind="spiral" className="inline" />
                  </label>
                  <input
                    id="room-code"
                    className="code-input"
                    value={code}
                    maxLength={6}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => {
                      setLobbyResult(null);
                      setCode(event.target.value.toUpperCase());
                    }}
                    placeholder="ABC123"
                  />
                  {code.trim() && (
                    <small className="muted">Codes are six letters or numbers.</small>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      ) : (
        <div className="play">
          <div className="main-col">
            <div className="hud">
              <span className="chip strong">{modeLabel}</span>
              <span className="chip">{level}</span>
              {room && (
                <span className={"chip live" + (online ? "" : " off")}>
                  <i />
                  {online ? "Live" : "Reconnecting"}
                </span>
              )}
              <span className="stats">
                <span className="stat">
                  <small>Score</small>
                  <b>{score}</b>
                </span>
                <span className="stat">
                  <small>Misses</small>
                  <b>{mistakes}</b>
                </span>
                <span className="stat">
                  <small>Time</small>
                  <b>{waiting ? "--:--" : time(elapsed)}</b>
                </span>
              </span>
            </div>
            {room && waiting ? (
              <section className="waiting" aria-live="polite">
                <div className="waiting-seats">
                  <span className={"seat-slot c-" + activeCharacter}>
                    <Sprite who={activeCharacter} />
                    <b>{self?.name ?? name} (you)</b>
                  </span>
                  <span className="seat-slot empty">
                    <span className="empty-seat" aria-hidden="true">
                      ?
                    </span>
                    <b>Open seat</b>
                    <span className="note seat-note" aria-hidden="true">
                      saving this one!
                      <Doodle kind="arrow" />
                    </span>
                  </span>
                </div>
                <div>
                  <p className="kicker">Room code</p>
                  <div
                    className="code-tiles"
                    aria-label={"Room code " + room.code.split("").join(" ")}
                  >
                    {room.code.split("").map((letter, i) => (
                      <span key={i}>{letter}</span>
                    ))}
                  </div>
                </div>
                <div className="waiting-actions">
                  <button className="btn primary" onClick={() => void copyInvite()}>
                    {copied ? <Check size={17} /> : <Copy size={17} />}
                    {copied ? "Link copied" : "Copy invite link"}
                  </button>
                  {canShare && (
                    <button className="btn" onClick={() => void shareInvite()}>
                      <Share2 size={17} /> Share
                    </button>
                  )}
                </div>
                <p className="muted small">
                  {room.mode === "shared"
                    ? "Co-op: one board, and the first right answer claims the square."
                    : "Race: matching puzzles on separate boards. First to finish wins."}{" "}
                  The grid unlocks when your friend joins.
                </p>
              </section>
            ) : (
              <div className="board-wrap">
                <Doodle kind="sparkle" className="margin m-star" />
                <Doodle kind="burst" className="margin m-burst" />
                <Doodle kind="squiggle" className="margin m-squiggle" />
                <Doodle kind="zigzag" className="margin m-zigzag" />
                <div
                  className={"board" + (finished ? " done" : "") + (paused ? " is-paused" : "")}
                  role="group"
                  aria-label={level + " sudoku board"}
                >
                  {!paused && digits.map((_, box) => (
                    <div className="box" key={box}>
                      {digits.map((__, i) =>
                        renderCell(
                          Math.floor(box / 3) * 27 +
                            (box % 3) * 3 +
                            Math.floor(i / 3) * 9 +
                            (i % 3),
                        ),
                      )}
                    </div>
                  ))}
                </div>
                {paused && (
                  <section className="paused-overlay" role="status" aria-live="polite">
                    <Pause size={30} aria-hidden="true" />
                    <h2>Game paused</h2>
                    <p>{!focused ? "Return to this window to continue." :
                      room && (!online || !presenceConfirmed) ? "Confirming your connection…" :
                      room?.presenceSession !== presenceSession ? "This seat was opened in another tab. Rejoin from the lobby." :
                      room ? "Waiting for both players to return." : "Your timer is paused."}</p>
                    {room ? <>
                      <p>The timer is stopped and both boards are hidden. Play resumes when both players are focused and connected.</p>
                      {forfeitSeconds !== null && <strong className="pause-countdown">
                        {opponent?.ready ? "Return in " : "Opponent has "}{forfeitSeconds}s{opponent?.ready ? " to avoid forfeiting." : " to return."}
                      </strong>}
                      <small>A player away for more than 60 seconds forfeits to a present opponent. If both are away, neither wins automatically.</small>
                    </> : <p>Your board stays hidden until you return.</p>}
                  </section>
                )}
              </div>
            )}
            <p className="keys-hint" hidden={waiting}>
              <kbd>1</kbd>–<kbd>9</kbd> place · <kbd>←</kbd>
              <kbd>↑</kbd>
              <kbd>→</kbd>
              <kbd>↓</kbd> move · <kbd>N</kbd> notes · <kbd>⌫</kbd> clear notes
            </p>
          </div>

          <aside className="side-col">
            <section className="companion">
              <Sprite who={activeCharacter} pose={pose} />
              <p className={"bubble " + feedback.kind} aria-live="polite">
                {feedback.text}
              </p>
              {feedback.kind !== "plain" && (
                <Doodle
                  key={feedback.text + (fx?.key ?? "")}
                  kind={feedback.kind === "good" ? "sparkle" : "spiral"}
                  className={"bubble-doodle " + feedback.kind}
                />
              )}
            </section>

            {room?.started && (
              <section className="panel versus" aria-label="Scoreboard">
                <div className="players">
                  {room.seats.map((seat) => (
                    <div className={"player c-" + seat.character} key={seat.id}>
                      <Avatar who={seat.character} />
                      <span className="player-name">
                        <b>
                          {seat.name}
                          {seat.id === room.selfId ? " (you)" : ""}
                        </b>
                        <small>
                          {seat.progress} squares · {misses(seat.mistakes)}
                        </small>
                      </span>
                      <span className="player-score">{seat.score}</span>
                      {room.mode === "race" && (
                        <span className="bar" aria-hidden="true">
                          <i style={{ width: percent(seat.progress, toFill) }} />
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                {room.mode === "shared" && (
                  <div className="bar split" aria-hidden="true">
                    {room.seats.map((seat) => (
                      <i
                        key={seat.id}
                        className={"c-" + seat.character}
                        style={{ width: percent(seat.progress, toFill) }}
                      />
                    ))}
                  </div>
                )}
                {room.seats.some((seat) => seat.activity.length) && (
                  <ul className="activity">
                    {room.seats
                      .flatMap((seat) => seat.activity)
                      .slice(0, 3)
                      .map((line, index) => (
                        <li key={index + line}>{line}</li>
                      ))}
                  </ul>
                )}
              </section>
            )}

            {finished ? (
              <section className="panel done-card">
                <b>{resultTitle}</b>
                <p className="muted">
                  {time(elapsed)} · {score} points · {misses(mistakes)}
                </p>
                {!room && (
                  <button className="btn primary" onClick={startSolo}>
                    New {difficulty} puzzle <ArrowRight size={17} />
                  </button>
                )}
                <button className="btn" onClick={() => void newGame()}>
                  Back to lobby
                </button>
              </section>
            ) : (
              !waiting && (
                <section className="panel pad" aria-label="Number pad">
                  <div className="tools">
                    <button
                      className={"tool" + (notesMode ? " on" : "")}
                      onClick={() => setNotesMode((value) => !value)}
                      disabled={paused}
                      aria-pressed={notesMode}
                    >
                      <Pencil size={16} /> Notes {notesMode ? "on" : "off"}
                    </button>
                    <button className="tool" disabled={paused} onClick={() => void move(0, true)}>
                      <Eraser size={16} /> Clear notes
                    </button>
                  </div>
                  <div className={"keys" + (notesMode ? " noting" : "")}>
                    {digits.map((digit, i) => (
                      <button
                        key={digit}
                        className="key"
                        onClick={() => void move(digit)}
                        disabled={paused || remaining[i] === 0}
                        aria-label={
                          (notesMode ? "Note " : "Place ") +
                          digit +
                          ", " +
                          (paused ? "hidden" : remaining[i]) +
                          " left"
                        }
                      >
                        <b>{digit}</b>
                        <small>{paused ? "–" : remaining[i] || <Check size={11} strokeWidth={3} />}</small>
                      </button>
                    ))}
                  </div>
                </section>
              )
            )}
          </aside>
        </div>
      )}

      {playing && finished && closedFor !== gameKey && (
        <ResultDialog onDismiss={() => setClosedFor(gameKey)}>
          <div className="sheet-body">
            {won && (
              <div className="confetti" aria-hidden="true">
                {Array.from({ length: 28 }, (_, i) => {
                  const angle = i * 2.4;
                  const reach = 120 + ((i * 29) % 140);
                  return (
                    <i
                      key={i}
                      style={
                        {
                          "--x": Math.round(Math.cos(angle) * reach) + "px",
                          "--y": Math.round(Math.sin(angle) * reach - 70) + "px",
                          "--r": (i * 53) % 360 + "deg",
                          "--t": (i % 6) * 60 + "ms",
                          "--k": confettiColors[i % confettiColors.length],
                        } as CSSProperties
                      }
                    />
                  );
                })}
              </div>
            )}
            <Sprite who={activeCharacter} pose={pose} className="result-sprite" />
            {won && (
              <>
                <Doodle kind="sparkle" className="result-star left" />
                <Doodle kind="burst" className="result-star right" />
              </>
            )}
            <h2 id="result-title" className="scribbled">
              {resultTitle}
              <Doodle kind={won ? "squiggle" : "zigzag"} className="under" />
            </h2>
            <p className="muted">{resultLine}</p>
            <dl className="result-stats">
              <div>
                <dt>Time</dt>
                <dd>{time(elapsed)}</dd>
              </div>
              <div>
                <dt>Score</dt>
                <dd>{score}</dd>
              </div>
              <div>
                <dt>Misses</dt>
                <dd>{mistakes}</dd>
              </div>
            </dl>
            {opponent && (
              <p className="muted small">
                {opponent.name}: {opponent.score} points · {misses(opponent.mistakes)}
              </p>
            )}
            <div className="result-actions">
              {!room && (
                <button className="btn primary big" onClick={startSolo}>
                  New {difficulty} puzzle <ArrowRight size={18} />
                </button>
              )}
              <button className="btn" onClick={() => void newGame()}>
                Back to lobby
              </button>
              <form method="dialog">
                <button className="btn ghost">View board</button>
              </form>
            </div>
          </div>
        </ResultDialog>
      )}

      <dialog
        ref={helpRef}
        className="sheet help"
        aria-labelledby="help-title"
        onClose={() => setHelpOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="sheet-body">
          <h2 id="help-title">
            <span className="scribbled">
              How to play
              <Doodle kind="squiggle" className="under" />
            </span>
          </h2>
          <Doodle kind="grid" className="corner-doodle" />
          <p className="muted">
            Fill every row, column, and 3×3 box with 1 to 9. Each number
            appears exactly once in each.
          </p>
          <ul className="guide">
            <li>
              <User size={18} />
              <span>
                <b>Solo</b> Your own puzzle at your own pace.
              </span>
            </li>
            <li>
              <Users size={18} />
              <span>
                <b>Co-op</b> One shared board. The first right answer keeps
                the square and its points.
              </span>
            </li>
            <li>
              <Swords size={18} />
              <span>
                <b>Race</b> Matching puzzles on separate boards. Watch each
                other’s progress bar.
              </span>
            </li>
            <li>
              <Pencil size={18} />
              <span>
                <b>Points</b> 10 base, plus 2 for each extra candidate the
                square had, times the difficulty. Wrong guesses earn nothing.
              </span>
            </li>
          </ul>
          <p className="keys-hint">
            <kbd>1</kbd>–<kbd>9</kbd> place · <kbd>←</kbd>
            <kbd>↑</kbd>
            <kbd>→</kbd>
            <kbd>↓</kbd> move · <kbd>N</kbd> notes · <kbd>⌫</kbd> clear notes
          </p>
          <form method="dialog">
            <button className="btn primary big">
              Got it <Check size={18} />
            </button>
          </form>
        </div>
      </dialog>
    </main>
  );
}
