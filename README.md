# Nonogram Solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/azkia13/nonogram-solver-01/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/azkia13/nonogram-solver-01/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A fast, deterministic nonogram (paint-by-numbers) solver written from scratch in plain TypeScript, with no dependencies and no network access. It reads every puzzle in a set, solves each one, and writes a valid grid for every instance.

## How it works

1. **Exact DP line solving.** For each row and column, a forward/backward dynamic program over the block clues computes which cells are filled or empty in *every* placement consistent with what is already known. Forced cells are applied to all rows and columns until a fixed point.
2. **Deterministic search.** When line solving stalls, the solver branches on the placements of the most constrained line (fewest consistent placements), with full propagation at each node, falling back to a binary branch on a single cell when a line has too many placements.
3. **Work-based budgets, never the clock.** Each puzzle gets a node budget scaled by its size, so two runs always write byte-identical output.

## Running

```sh
node main.ts
```

It reads puzzles from `MAKEFUN_INPUT_DIR` (default `/input`) and writes `solution.txt` per instance into `MAKEFUN_OUTPUT_DIR` (default `/output`).
