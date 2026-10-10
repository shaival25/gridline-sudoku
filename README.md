# Gridline

A Sudoku table for solo practice and two-player games. Choose Sam or Tish before starting; each character sets the notebook colors and artwork, and either character can play any mode. Choose Shared board to claim correct squares together, or Friendly race to solve matching puzzles on separate boards. Invite links use a six-character room code; a room has two seats and begins when the second player joins. Each seat's character is saved in the existing room state, with Sam as the default for older rooms. Player tokens are stored in browser local storage by room. Race APIs return only the current player's board and notes, plus the opponent's character, score, and progress.

Puzzles are generated for Easy and Medium and drawn from validated, uniquely solvable hard and expert seeds with randomized Sudoku-preserving row, column, and digit transformations. Correct fills earn `round((10 + 2 × (candidate count before the move - 1)) × multiplier)` points, with candidates capped below at one. Multipliers are Easy ×1, Medium ×1.25, Hard ×1.5, Expert ×2. The candidate count is a transparent proxy for cell difficulty. Incorrect entries earn no points and increment mistakes.

Rooms and moves are stored in the `rooms` D1 table. Each room update uses a version compare-and-swap so simultaneous correct moves cannot claim one square or score twice. Create the D1 migration with `npm run db:generate`; deploy with the Cloudflare `DB` binding configured for the D1 database and apply the generated SQL migration before serving room routes. Solo practice works without D1.

The board supports number keys, arrow navigation, pencil notes, and clearing notes with Backspace. Room notes are private to each seat. Light and dark preferences are stored locally and default to the system theme.
