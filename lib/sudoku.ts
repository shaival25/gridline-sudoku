export type Difficulty = "easy" | "medium" | "hard" | "expert";
export type Mode = "shared" | "race";
export type Board = number[];
export type Puzzle = { puzzle: Board; solution: Board };

const PATTERN = (row: number, column: number): number =>
  (row * 3 + Math.floor(row / 3) + column) % 9;
const shuffled = <T>(items: T[]): T[] => {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [items[index], items[swap]] = [items[swap]!, items[index]!];
  }
  return items;
};

export function countSolutions(input: Board, limit = 2): number {
  const board = [...input];
  for (let row = 0; row < 9; row += 1) {
    const rowValues = board.slice(row * 9, row * 9 + 9).filter(Boolean);
    const columnValues = Array.from(
      { length: 9 },
      (_, column) => board[row + column * 9]!,
    ).filter(Boolean);
    if (
      new Set(rowValues).size !== rowValues.length ||
      new Set(columnValues).size !== columnValues.length
    )
      return 0;
  }
  for (let boxRow = 0; boxRow < 3; boxRow += 1)
    for (let boxColumn = 0; boxColumn < 3; boxColumn += 1) {
      const values = Array.from(
        { length: 9 },
        (_, index) =>
          board[
            boxRow * 27 +
              boxColumn * 3 +
              Math.floor(index / 3) * 9 +
              (index % 3)
          ]!,
      ).filter(Boolean);
      if (new Set(values).size !== values.length) return 0;
    }
  function solve(): number {
    let best = -1,
      options: number[] | null = null;
    for (let index = 0; index < 81; index += 1) {
      if (board[index]) continue;
      const possible = candidatesFor(board, index);
      if (!possible.length) return 0;
      if (!options || possible.length < options.length) {
        best = index;
        options = possible;
        if (possible.length === 1) break;
      }
    }
    if (best < 0) return 1;
    let count = 0;
    for (const value of options!) {
      board[best] = value;
      count += solve();
      if (count >= limit) break;
    }
    board[best] = 0;
    return count;
  }
  return solve();
}

function findSolution(input: Board): Board | null {
  const board = [...input];
  function solve(): boolean {
    let best = -1,
      options: number[] | null = null;
    for (let index = 0; index < 81; index += 1) {
      if (board[index]) continue;
      const possible = candidatesFor(board, index);
      if (!possible.length) return false;
      if (!options || possible.length < options.length) {
        best = index;
        options = possible;
        if (possible.length === 1) break;
      }
    }
    if (best < 0) return true;
    for (const value of options!) {
      board[best] = value;
      if (solve()) return true;
    }
    board[best] = 0;
    return false;
  }
  return solve() ? board : null;
}

function transform(puzzle: Board): Board {
  const groups = shuffled([0, 1, 2]);
  const rows = groups.flatMap((group) =>
    shuffled([0, 1, 2]).map((row) => group * 3 + row),
  );
  const columns = shuffled([0, 1, 2]).flatMap((group) =>
    shuffled([0, 1, 2]).map((column) => group * 3 + column),
  );
  const digits = shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  return rows.flatMap((row) =>
    columns.map((column) =>
      puzzle[row * 9 + column] ? digits[puzzle[row * 9 + column]! - 1]! : 0,
    ),
  );
}

export function generatePuzzle(difficulty: Difficulty): Puzzle {
  if (difficulty === "hard" || difficulty === "expert") {
    const seed =
      difficulty === "hard"
        ? "000000907000420180000705026100904000050000040000507009920108000034059000507000000"
        : "100007090030020008009600500005300900010080002600004000300000010040000007007000300";
    const puzzle = transform([...seed].map(Number));
    const solution = findSolution(puzzle);
    if (!solution || countSolutions(puzzle) !== 1)
      throw new Error("Generated puzzle is not unique");
    return { puzzle, solution };
  }
  const solution = transform(
    Array.from(
      { length: 81 },
      (_, index) => PATTERN(Math.floor(index / 9), index % 9) + 1,
    ),
  );
  const puzzle = [...solution];
  const removals: Record<"easy" | "medium", number> = { easy: 34, medium: 41 };
  let removed = 0;
  for (const index of shuffled(Array.from({ length: 81 }, (_, i) => i))) {
    if (removed >= removals[difficulty]) break;
    const value = puzzle[index]!;
    puzzle[index] = 0;
    if (countSolutions(puzzle) === 1) removed += 1;
    else puzzle[index] = value;
  }
  if (countSolutions(puzzle) !== 1)
    throw new Error("Generated puzzle is not unique");
  return { puzzle, solution };
}

export function candidatesFor(board: Board, index: number): number[] {
  if (board[index]) return [];
  const row = Math.floor(index / 9),
    column = index % 9;
  const used = new Set<number>();
  for (let i = 0; i < 9; i += 1) {
    used.add(board[row * 9 + i]!);
    used.add(board[i * 9 + column]!);
    used.add(
      board[
        Math.floor(row / 3) * 27 +
          Math.floor(column / 3) * 3 +
          Math.floor(i / 3) * 9 +
          (i % 3)
      ]!,
    );
  }
  return Array.from({ length: 9 }, (_, i) => i + 1).filter(
    (value) => !used.has(value),
  );
}

export function scoreFor(
  difficulty: Difficulty,
  candidateCount: number,
): number {
  const multiplier: Record<Difficulty, number> = {
    easy: 1,
    medium: 1.25,
    hard: 1.5,
    expert: 2,
  };
  return Math.round(
    (10 + Math.max(0, candidateCount - 1) * 2) * multiplier[difficulty],
  );
}
