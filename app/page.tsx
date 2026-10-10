"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clipboard,
  HelpCircle,
  Moon,
  Pencil,
  RotateCcw,
  Sun,
  Users,
  X,
} from "lucide-react";
import {
  candidatesFor,
  generatePuzzle,
  scoreFor,
  type Board,
  type Difficulty,
  type Mode,
} from "@/lib/sudoku";
import type { PublicRoom } from "@/lib/rooms";

type Feedback = { text: string; kind: "good" | "bad" | "plain" };
type Snapshot = { room: PublicRoom; token: string };
const levels: { id: Difficulty; label: string }[] = [
  { id: "easy", label: "Easy" },
  { id: "medium", label: "Medium" },
  { id: "hard", label: "Hard" },
  { id: "expert", label: "Expert" },
];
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

export default function Home() {
  const [mode, setMode] = useState<Mode>("shared");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [name, setName] = useState("You");
  const [soloPuzzle, setSoloPuzzle] = useState<Board>(starterPuzzle);
  const [soloSolution, setSoloSolution] = useState<Board>(starterSolution);
  const [soloBoard, setSoloBoard] = useState<Board>(starterPuzzle);
  const [soloNotes, setSoloNotes] = useState<Record<number, number[]>>({});
  const [room, setRoom] = useState<PublicRoom | null>(null);
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [selected, setSelected] = useState(40);
  const [notesMode, setNotesMode] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({
    text: "Pick a square and let’s go.",
    kind: "plain",
  });
  const [status, setStatus] = useState("Ready for a little brain stretch?");
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(true);
  const [copied, setCopied] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [soloScore, setSoloScore] = useState(0);
  const [soloMistakes, setSoloMistakes] = useState(0);
  const roomRef = useRef(room);
  const ownedRoom = useRef<{ code: string; token: string } | null>(null);
  const modalRef = useRef<HTMLElement>(null);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const board = room?.board ?? soloBoard;
  const puzzle = room?.puzzle ?? soloPuzzle;
  const self = room?.seats.find((seat) => seat.id === room.selfId);
  const opponent = room?.seats.find((seat) => seat.id !== room.selfId);
  const won = room
    ? room.winner === room.selfId || room.winner === "draw"
    : board.every(Boolean);
  const finished = room ? Boolean(room.winner) : board.every(Boolean);
  let roomLabel = "SOLO PRACTICE";
  if (room) roomLabel = room.started ? "ROOM IN PLAY" : "WAITING ROOM";
  let roomHeadline = "Your room is ready";
  let roomSubline = "Invite someone to join the puzzle.";
  if (room?.started) {
    roomSubline = room.winner
      ? "What a lovely game."
      : "Every correct square earns points.";
    if (room.winner === "draw") roomHeadline = "It’s a draw!";
    else if (room.winner === room.selfId) roomHeadline = "You solved it!";
    else if (room.winner)
      roomHeadline = (opponent?.name ?? "Your friend") + " got it!";
    else roomHeadline = "You’re playing together";
  }
  const keypad = useMemo(() => Array.from({ length: 9 }, (_, i) => i + 1), []);
  const acceptRoom = useCallback((snapshot: PublicRoom): void => {
    if (!roomRef.current || roomRef.current.version <= snapshot.version) {
      roomRef.current = snapshot;
      setRoom(snapshot);
    }
  }, []);

  useEffect(() => {
    if (!startedAt) return;
    const timer = window.setInterval(() => {
      if (!finished) setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [finished, startedAt]);

  useEffect(() => {
    const roomCode = room?.code;
    if (!roomCode || !token) return;
    let cancelled = false;
    let timer = 0;
    const poll = async (): Promise<void> => {
      try {
        const fresh = await request<{ room: PublicRoom }>(
          "/api/rooms/" + roomCode,
          { headers: { authorization: "Bearer " + token } },
        );
        if (!cancelled) {
          acceptRoom(fresh.room);
          if (fresh.room.startedAt) {
            setStartedAt((old) => old ?? fresh.room.startedAt);
            if (!startedAt)
              setElapsed(
                Math.floor((Date.now() - fresh.room.startedAt) / 1000),
              );
          }
          setOnline(true);
          setStatus(
            fresh.room.started
              ? "You’re in the game together."
              : "Waiting for your friend to join…",
          );
        }
      } catch {
        if (!cancelled) {
          setOnline(false);
          setStatus("Reconnecting… your game is safe.");
        }
      }
      if (!cancelled) timer = window.setTimeout(() => void poll(), 800);
    };
    timer = window.setTimeout(() => void poll(), 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [acceptRoom, room?.code, startedAt, token]);

  const saveName = (value: string): void => {
    const clean = value.slice(0, 20);
    setName(clean);
    localStorage.setItem("gridline-name", clean);
  };
  const loadRoom = useCallback((snapshot: Snapshot): void => {
    roomRef.current = snapshot.room;
    setRoom(snapshot.room);
    setToken(snapshot.token);
    setCode(snapshot.room.code);
    ownedRoom.current = { code: snapshot.room.code, token: snapshot.token };
    localStorage.setItem(tokenKey(snapshot.room.code), snapshot.token);
    setSelected(40);
    setStartedAt(snapshot.room.startedAt);
    setElapsed(
      snapshot.room.startedAt
        ? Math.floor((Date.now() - snapshot.room.startedAt) / 1000)
        : 0,
    );
    setFeedback({
      text: snapshot.room.started
        ? "Your friend is here. Have fun!"
        : "Share your invite and wait for your friend.",
      kind: "good",
    });
    window.history.replaceState({}, "", "?room=" + snapshot.room.code);
  }, []);
  const join = useCallback(
    async (inviteCode: string, playerName: string): Promise<void> => {
      setBusy(true);
      setStatus("Joining your friend…");
      try {
        const savedToken =
          localStorage.getItem(tokenKey(inviteCode)) || undefined;
        const snapshot = await request<Snapshot>(
          "/api/rooms/" + inviteCode + "/join",
          {
            method: "POST",
            body: JSON.stringify({ name: playerName, token: savedToken }),
          },
        );
        loadRoom(snapshot);
      } catch (error) {
        setFeedback({
          text:
            error instanceof Error ? error.message : "Couldn’t join that room.",
          kind: "bad",
        });
        setStatus("Check the invite code and try again.");
      } finally {
        setBusy(false);
      }
    },
    [loadRoom],
  );

  useEffect(() => {
    let frame = 0;
    frame = window.requestAnimationFrame(() => {
      const savedName = localStorage.getItem("gridline-name");
      if (savedName) setName(savedName);
      const savedTheme = localStorage.getItem("gridline-theme");
      setDark(
        savedTheme
          ? savedTheme === "dark"
          : window.matchMedia("(prefers-color-scheme: dark)").matches,
      );
      const invite = new URLSearchParams(window.location.search).get("room");
      if (invite) {
        const inviteCode = invite.toUpperCase();
        setCode(inviteCode);
        if (localStorage.getItem(tokenKey(inviteCode)))
          void join(inviteCode, savedName || "Guest");
        else setStatus("Add your name, then join your friend’s room.");
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [join]);
  const createRoom = async (): Promise<void> => {
    setBusy(true);
    setStatus("Making your room…");
    try {
      const snapshot = await request<Snapshot>("/api/rooms", {
        method: "POST",
        body: JSON.stringify({ action: "create", mode, difficulty, name }),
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
    const generated = generatePuzzle(difficulty);
    setRoom(null);
    roomRef.current = null;
    setToken("");
    ownedRoom.current = null;
    setSoloPuzzle(generated.puzzle);
    setSoloSolution(generated.solution);
    setSoloBoard(generated.puzzle);
    setSoloNotes({});
    setSoloScore(0);
    setSoloMistakes(0);
    setElapsed(0);
    setStartedAt(Date.now());
    setSelected(40);
    window.history.replaceState({}, "", window.location.pathname);
    setFeedback({
      text: "A fresh " + difficulty + " puzzle, just for you.",
      kind: "good",
    });
    setStatus("Playing solo");
  };
  const leaveGame = async (): Promise<void> => {
    const current = ownedRoom.current;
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
    setRoom(null);
    roomRef.current = null;
    setToken("");
    ownedRoom.current = null;
    setStartedAt(null);
    window.history.replaceState({}, "", window.location.pathname);
    setStatus("Back at the table.");
  };

  const move = useCallback(
    async (value: number, erase = false): Promise<void> => {
      const current = roomRef.current;
      const currentBoard = current?.board ?? soloBoard;
      const currentPuzzle = current?.puzzle ?? soloPuzzle;
      if (
        selected < 0 ||
        selected >= 81 ||
        currentPuzzle[selected] ||
        currentBoard[selected] ||
        (current && (!current.started || current.winner)) ||
        (!current && currentBoard.every(Boolean))
      )
        return;
      if (erase) {
        if (current) {
          try {
            const saved = await request<{ room: PublicRoom }>(
              "/api/rooms/" + current.code + "/notes",
              {
                method: "POST",
                body: JSON.stringify({ token, index: selected, values: [] }),
              },
            );
            acceptRoom(saved.room);
          } catch {
            setOnline(false);
          }
        } else setSoloNotes((old) => ({ ...old, [selected]: [] }));
        return;
      }
      if (notesMode) {
        if (current) {
          const existing = current.notes[selected] ?? [];
          const values = existing.includes(value)
            ? existing.filter((item) => item !== value)
            : [...existing, value];
          try {
            const saved = await request<{ room: PublicRoom }>(
              "/api/rooms/" + current.code + "/notes",
              {
                method: "POST",
                body: JSON.stringify({ token, index: selected, values }),
              },
            );
            acceptRoom(saved.room);
          } catch {
            setOnline(false);
          }
        } else
          setSoloNotes((old) => {
            const values = old[selected] ?? [];
            return {
              ...old,
              [selected]: values.includes(value)
                ? values.filter((item) => item !== value)
                : [...values, value],
            };
          });
        return;
      }
      if (current) {
        const before =
          current.seats.find((seat) => seat.id === current.selfId)?.mistakes ??
          0;
        try {
          const updated = await request<{ room: PublicRoom }>(
            "/api/rooms/" + current.code + "/move",
            {
              method: "POST",
              body: JSON.stringify({ token, index: selected, value }),
            },
          );
          acceptRoom(updated.room);
          setOnline(true);
          const after =
            updated.room.seats.find((seat) => seat.id === updated.room.selfId)
              ?.mistakes ?? before;
          if (after > before)
            setFeedback({
              text: "Not quite — try another number. No points lost.",
              kind: "bad",
            });
          else if (updated.room.board[selected] === value)
            setFeedback({
              text: "Nice one! The square is yours.",
              kind: "good",
            });
        } catch {
          setOnline(false);
          setFeedback({
            text: "That move couldn’t reach the room. Reconnecting…",
            kind: "bad",
          });
        }
      } else if (soloSolution[selected] === value) {
        const points = scoreFor(
          difficulty,
          candidatesFor(currentBoard, selected).length,
        );
        setSoloBoard((old) =>
          old.map((number, index) => (index === selected ? value : number)),
        );
        setSoloNotes((old) => ({ ...old, [selected]: [] }));
        setSoloScore((score) => score + points);
        setFeedback({ text: "Lovely! +" + points + " points.", kind: "good" });
      } else {
        setSoloMistakes((count) => count + 1);
        setFeedback({
          text: "Not quite — try another number. No points lost.",
          kind: "bad",
        });
      }
    },
    [
      difficulty,
      notesMode,
      selected,
      acceptRoom,
      soloBoard,
      soloPuzzle,
      soloSolution,
      token,
    ],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        helpOpen
      )
        return;
      const delta: Record<string, number> = {
        ArrowUp: -9,
        ArrowDown: 9,
        ArrowLeft: -1,
        ArrowRight: 1,
      };
      if (event.key in delta) {
        event.preventDefault();
        setSelected((cell) =>
          Math.max(0, Math.min(80, cell + delta[event.key]!)),
        );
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
  }, [helpOpen, move]);

  useEffect(() => {
    if (!helpOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const helpButton = helpButtonRef.current;
    modalRef.current?.querySelector<HTMLElement>("button")?.focus();
    const onDialogKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setHelpOpen(false);
        return;
      }
      if (event.key !== "Tab" || !modalRef.current) return;
      const buttons = Array.from(
        modalRef.current.querySelectorAll<HTMLElement>("button"),
      );
      if (!buttons.length) return;
      if (event.shiftKey && document.activeElement === buttons[0]) {
        event.preventDefault();
        buttons.at(-1)?.focus();
      } else if (!event.shiftKey && document.activeElement === buttons.at(-1)) {
        event.preventDefault();
        buttons[0]?.focus();
      }
    };
    window.addEventListener("keydown", onDialogKey);
    return () => {
      window.removeEventListener("keydown", onDialogKey);
      (previous ?? helpButton)?.focus();
    };
  }, [helpOpen]);

  const copyInvite = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(
        window.location.origin + "/?room=" + (room?.code ?? code),
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setFeedback({
        text: "Copy didn’t work here — copy the address bar link instead.",
        kind: "bad",
      });
    }
  };
  const toggleTheme = (): void => {
    const next = !dark;
    setDark(next);
    localStorage.setItem("gridline-theme", next ? "dark" : "light");
  };
  const time = (seconds: number): string =>
    Math.floor(seconds / 60)
      .toString()
      .padStart(2, "0") +
    ":" +
    (seconds % 60).toString().padStart(2, "0");
  const newGame = async (): Promise<void> => {
    if (room) await leaveGame();
    startSolo();
  };

  return (
    <main className={"app-shell " + (dark ? "theme-dark" : "theme-light")}>
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Gridline home">
          <span className="brand-mark">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span>
            gridline<span className="brand-period">.</span>
          </span>
        </Link>
        <div className="top-actions">
          <button
            ref={helpButtonRef}
            className="quiet-button"
            onClick={() => setHelpOpen(true)}
          >
            <HelpCircle size={17} />
            <span>How to play</span>
          </button>
          <button
            className="icon-button theme-button"
            onClick={toggleTheme}
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>
      <div className="page-wrap">
        <section className="intro">
          <div className="eyebrow">
            <span className="sparkle">✦</span> A LITTLE PUZZLE, A LOT OF FUN
          </div>
          <h1>
            A little focus.
            <br />
            <span>A friendly rivalry.</span>
          </h1>
          <p>
            Settle in for a sudoku, solo or together. Every square is a small
            win.
          </p>
          <div className="mascot" aria-hidden="true">
            <span className="mascot-face">
              <i />
              <i />
              <b />
            </span>
            <span className="mascot-spark">✦</span>
          </div>
        </section>
        <div className="game-layout">
          <section className="play-column" aria-label="Sudoku game">
            <div className="game-meta">
              <div className="meta-left">
                <span className="live-dot" />
                <span>{roomLabel}</span>
                <span className="meta-divider">·</span>
                <span>{(room?.difficulty ?? difficulty).toUpperCase()}</span>
              </div>
              <div className="timer">
                <span>◷</span> {time(elapsed)}
              </div>
            </div>
            <div className="board-frame">
              <div className="coordinates" aria-hidden="true">
                {"ABCDEFGHI".split("").map((letter) => (
                  <span key={letter}>{letter}</span>
                ))}
              </div>
              <div
                className="sudoku-board"
                role="grid"
                aria-label={(room?.difficulty ?? difficulty) + " sudoku board"}
              >
                {board.map((value, index) => {
                  const given = puzzle[index] !== 0,
                    isSelected = selected === index,
                    noteValues = room
                      ? (room.notes[index] ?? [])
                      : (soloNotes[index] ?? []);
                  return (
                    <button
                      key={index}
                      role="gridcell"
                      aria-selected={isSelected}
                      aria-label={
                        "Row " +
                        (Math.floor(index / 9) + 1) +
                        ", column " +
                        ((index % 9) + 1) +
                        (given ? ", given" : "") +
                        (value ? ", " + value : ", empty") +
                        (noteValues.length
                          ? ", notes " + noteValues.join(", ")
                          : "")
                      }
                      className={
                        "cell " +
                        (given ? "given" : "editable") +
                        (isSelected ? " selected" : "")
                      }
                      onClick={() => setSelected(index)}
                      disabled={Boolean(room && (!room.started || room.winner))}
                    >
                      {value ? (
                        <span>{value}</span>
                      ) : noteValues.length ? (
                        <span className="cell-notes">
                          {keypad.map((number) => (
                            <i key={number}>
                              {noteValues.includes(number) ? number : ""}
                            </i>
                          ))}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="board-bottom">
              <div className="feedback-line" aria-live="polite">
                <span className={"feedback-dot " + feedback.kind} />
                {feedback.text}
              </div>
              <div className="mistakes">
                Score <b>{self?.score ?? soloScore}</b> · Miss{" "}
                <b>{self?.mistakes ?? soloMistakes}</b>
              </div>
            </div>
            <div className="board-tools">
              <button
                className={"tool-button " + (notesMode ? "tool-active" : "")}
                onClick={() => setNotesMode((value) => !value)}
              >
                <Pencil size={16} /> Notes <kbd>N</kbd>
              </button>
              <button
                className="tool-button"
                onClick={() => void move(0, true)}
              >
                <RotateCcw size={16} /> Clear notes <kbd>⌫</kbd>
              </button>
              <div className="tool-hint">
                {room
                  ? online
                    ? "Synced with your friend"
                    : "Reconnecting…"
                  : "Your progress stays in this tab"}
              </div>
            </div>
            <div className="number-pad" aria-label="Enter a number">
              {keypad.map((number) => (
                <button
                  key={number}
                  className="number-key"
                  onClick={() => void move(number)}
                  disabled={Boolean(room && (!room.started || room.winner))}
                >
                  {number}
                </button>
              ))}
            </div>
            <div className="keyboard-hint">
              <span>⌨</span> <b>1–9</b> enter · <b>← ↑ → ↓</b> move · <b>N</b>{" "}
              notes · <b>⌫</b> erase
            </div>
          </section>
          <aside className="side-panel">
            <div className="panel-card setup-card">
              <div className="card-heading">
                <div>
                  <span className="card-kicker">YOUR LITTLE TABLE</span>
                  <h2>{room ? "Game room" : "Set up a game"}</h2>
                </div>
                <span className="avatar">
                  {(self?.name ?? name).slice(0, 1).toUpperCase()}
                </span>
              </div>
              <label className="field-label" htmlFor="player-name">
                Your name
              </label>
              <input
                id="player-name"
                className="name-input"
                maxLength={20}
                value={name}
                onChange={(event) => saveName(event.target.value)}
                placeholder="What should we call you?"
                disabled={Boolean(room)}
              />
              {!room ? (
                <>
                  <div className="field-label mode-label">Pick your game</div>
                  <div className="mode-options">
                    <button
                      className={
                        "mode-option " +
                        (mode === "shared" ? "mode-selected" : "")
                      }
                      onClick={() => setMode("shared")}
                    >
                      <span className="mode-icon shared-icon">
                        <Users size={16} />
                      </span>
                      <span>
                        <b>Shared board</b>
                        <small>Solve one puzzle as a team</small>
                      </span>
                      <i className="radio-dot" />
                    </button>
                    <button
                      className={
                        "mode-option " +
                        (mode === "race" ? "mode-selected" : "")
                      }
                      onClick={() => setMode("race")}
                    >
                      <span className="mode-icon race-icon">↗</span>
                      <span>
                        <b>Friendly race</b>
                        <small>Same puzzle, your own board</small>
                      </span>
                      <i className="radio-dot" />
                    </button>
                  </div>
                  <div className="field-label difficulty-label">
                    Choose difficulty
                  </div>
                  <div className="difficulty-options">
                    {levels.map((item) => (
                      <button
                        key={item.id}
                        className={
                          "difficulty-pill " +
                          (difficulty === item.id ? "difficulty-selected" : "")
                        }
                        onClick={() => setDifficulty(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <p className="mode-explanation">
                    {mode === "shared"
                      ? "Take turns filling the same board. The first correct fill claims the square."
                      : "Race on identical boards. Watch your friend’s progress as you solve."}
                  </p>
                  <button
                    className="primary-button"
                    onClick={() => void createRoom()}
                    disabled={busy}
                  >
                    <span>{busy ? "Setting things up…" : "Create a room"}</span>
                    <ArrowRight size={18} />
                  </button>
                  <div className="or-divider">
                    <span /> or <span />
                  </div>
                  <div className="join-row">
                    <input
                      aria-label="Room invite code"
                      className="code-input"
                      value={code}
                      maxLength={6}
                      onChange={(event) =>
                        setCode(event.target.value.toUpperCase())
                      }
                      placeholder="INVITE CODE"
                    />
                    <button
                      className="join-button"
                      onClick={() => void join(code.trim().toUpperCase(), name)}
                      disabled={busy}
                    >
                      Join
                    </button>
                  </div>
                  <button className="solo-link" onClick={startSolo}>
                    Just me for now <ArrowRight size={14} />
                  </button>
                </>
              ) : (
                <>
                  <div className="room-state">
                    <div className="room-state-icon">
                      {room.started ? (
                        <Check size={18} />
                      ) : (
                        <span className="waiting-bubble">•••</span>
                      )}
                    </div>
                    <div>
                      <b>{roomHeadline}</b>
                      <small>{roomSubline}</small>
                    </div>
                  </div>
                  <div className="invite-box">
                    <label htmlFor="invite-link">YOUR INVITE LINK</label>
                    <div>
                      <input
                        id="invite-link"
                        readOnly
                        value={
                          typeof window === "undefined"
                            ? ""
                            : window.location.origin + "/?room=" + room.code
                        }
                      />
                      <button
                        onClick={() => void copyInvite()}
                        aria-label="Copy invite link"
                      >
                        {copied ? <Check size={17} /> : <Clipboard size={17} />}
                      </button>
                    </div>
                  </div>
                  <div className="player-list">
                    {room.seats.map((seat) => (
                      <div
                        className={
                          "player-row " +
                          (seat.id === room.selfId
                            ? "player-self"
                            : "player-opponent")
                        }
                        key={seat.id}
                      >
                        <span className="player-avatar">
                          {seat.name.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="player-info">
                          <b>
                            {seat.name}
                            {seat.id === room.selfId ? " (you)" : ""}
                          </b>
                          <small>
                            {seat.id === room.selfId
                              ? "Your board"
                              : room.mode === "shared"
                                ? "On your team"
                                : "Their progress"}
                          </small>
                        </span>
                        <span className="player-score">
                          <b>{seat.score}</b>
                          <small>pts</small>
                        </span>
                      </div>
                    ))}
                  </div>
                  {opponent ? (
                    <div className="progress-block">
                      <div>
                        <span>Your progress</span>
                        <b>
                          {self?.progress ?? 0}/{totalProgress(room.puzzle)}
                        </b>
                      </div>
                      <div className="progress-track">
                        <i
                          style={{
                            width:
                              Math.round(
                                ((self?.progress ?? 0) /
                                  totalProgress(room.puzzle)) *
                                  100,
                              ) + "%",
                          }}
                        />
                      </div>
                      {room.mode === "race" && (
                        <>
                          <div className="opponent-progress-label">
                            <span>{opponent.name}</span>
                            <b>
                              {opponent.progress}/{totalProgress(room.puzzle)}
                            </b>
                          </div>
                          <div className="progress-track mint-track">
                            <i
                              style={{
                                width:
                                  Math.round(
                                    (opponent.progress /
                                      totalProgress(room.puzzle)) *
                                      100,
                                  ) + "%",
                              }}
                            />
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="waiting-note">
                      <span>☁</span>
                      <p>
                        Waiting for the other seat…
                        <small>As soon as they join, the puzzle starts.</small>
                      </p>
                    </div>
                  )}
                  <div className="activity">
                    <b>RECENT MOVES</b>
                    {room.seats
                      .flatMap((seat) => seat.activity)
                      .slice(0, 3)
                      .map((line, index) => (
                        <p key={index + line}>✦ {line}</p>
                      ))}
                    {room.seats.every((seat) => !seat.activity.length) && (
                      <p className="activity-empty">
                        Your first moves will show up here.
                      </p>
                    )}
                  </div>
                  <button
                    className="leave-button"
                    onClick={() => void leaveGame()}
                  >
                    Leave room <ArrowLeft size={15} />
                  </button>
                </>
              )}
            </div>
            <div className="score-note">
              <span className="score-spark">✦</span>
              <div>
                <b>Every square counts</b>
                <p>
                  Correct fills earn 10 base points, plus 2 points for each
                  extra candidate the square had before your move. Difficulty
                  multiplier: Easy ×1, Medium ×1.25, Hard ×1.5, Expert ×2. Notes
                  never count as answers.
                </p>
              </div>
            </div>
            {room && (
              <div className="room-status">
                <span className={online ? "online-dot" : "offline-dot"} />
                {status}
              </div>
            )}
          </aside>
        </div>
        <footer className="page-footer">
          <span>
            Made for curious minds <b>♡</b>
          </span>
          <button onClick={() => setHelpOpen(true)}>
            A tiny guide <ArrowRight size={13} />
          </button>
        </footer>
      </div>
      {won && (
        <div className="win-banner" role="status">
          <span>🎉</span> A puzzle well played!{" "}
          <button onClick={newGame}>Play again</button>
        </div>
      )}
      {helpOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setHelpOpen(false);
          }}
        >
          <section
            ref={modalRef}
            className="help-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="help-title"
          >
            <button
              className="modal-close"
              onClick={() => setHelpOpen(false)}
              aria-label="Close guide"
            >
              <X size={18} />
            </button>
            <span className="modal-spark">✦</span>
            <h2 id="help-title">The tiny guide</h2>
            <p>
              Fill each row, column, and 3×3 box with the numbers 1 through 9.
              Every number belongs once in each.
            </p>
            <div className="guide-tip">
              <b>Shared board</b>
              <span>
                You and your friend solve the same grid. The first right answer
                keeps the square.
              </span>
            </div>
            <div className="guide-tip">
              <b>Friendly race</b>
              <span>
                You race on matching puzzles while watching each other’s
                progress.
              </span>
            </div>
            <div className="guide-tip">
              <b>Little points</b>
              <span>
                Right answers earn 10 base points, plus 2 per extra possible
                candidate before the move, multiplied by difficulty. Wrong
                guesses earn zero.
              </span>
            </div>
            <button
              className="primary-button modal-done"
              onClick={() => setHelpOpen(false)}
            >
              Got it <Check size={17} />
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
