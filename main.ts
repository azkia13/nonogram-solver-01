// Nonogram solver — written from scratch for make.fun
// nonogram-solver-01-run-20261202.
//
// Strategy: exact DP line solving (forced cells over all consistent
// placements) iterated to a fixed point via a dirty-line queue, then
// deterministic DFS backtracking that branches on the placements of the
// most constrained line (fewest consistent placements, cached during
// propagation), falling back to a binary branch on a single cell.
// Budgets are work-based (node counts), never clock-based, so two runs
// produce byte-identical output.
//
// Plain TypeScript with erasable syntax only; Node builtins only.
// No network, no clock reads, no randomness.

import * as fs from "node:fs";
import * as path from "node:path";

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;
const COUNT_CAP = 512;

interface Puzzle {
  id: string;
  W: number;
  H: number;
  rowClues: number[][];
  colClues: number[][];
}

// ---------------------------------------------------------------- parsing

function parsePuzzle(id: string, text: string): Puzzle {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const head = lines[0].trim().split(/\s+/).map(Number);
  const W = head[0];
  const H = head[1];
  const rowClues: number[][] = [];
  for (let r = 0; r < H; r++) {
    const parts = lines[1 + r].trim().split(/\s+/).map(Number);
    rowClues.push(parts.length === 1 && parts[0] === 0 ? [] : parts);
  }
  const colClues: number[][] = [];
  for (let c = 0; c < W; c++) {
    const parts = lines[1 + H + c].trim().split(/\s+/).map(Number);
    colClues.push(parts.length === 1 && parts[0] === 0 ? [] : parts);
  }
  return { id, W, H, rowClues, colClues };
}

// ------------------------------------------------------- exact line solver
//
// For one line (length n) with block clue and some cells already known,
// decide which cells are FILLED / EMPTY in *every* placement consistent
// with the known cells, count the consistent placements (capped), or
// report contradiction (null).
//
// pre[b][i]: first b blocks fit inside cells [0, i), covering every
//   known-filled cell there.
// suf[b][i]: blocks b..k-1 fit inside cells [i, n), covering every
//   known-filled cell there.
// cnt[b][i]: number of such placements of the first b blocks in
//   [0, i), capped at cap + 1.

interface LineResult {
  forced: Uint8Array; // per cell: UNKNOWN (not forced), FILLED, EMPTY
  count: number; // number of consistent placements, capped at cap + 1
}

function solveLine(line: Uint8Array, clue: number[], cap: number): LineResult | null {
  const n = line.length;
  const k = clue.length;
  const canEmpty = new Uint8Array(n);
  const canFill = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    canEmpty[i] = line[i] !== FILLED ? 1 : 0;
    canFill[i] = line[i] !== EMPTY ? 1 : 0;
  }
  const fillBad = new Uint16Array(n + 1);
  for (let i = 0; i < n; i++) fillBad[i + 1] = fillBad[i] + (canFill[i] ? 0 : 1);
  const rangeFillable = (a: number, b: number): boolean => fillBad[b] - fillBad[a] === 0;

  const stride = n + 1;
  const pre = new Uint8Array((k + 1) * stride);
  pre[0] = 1;
  for (let i = 1; i <= n; i++) pre[i] = pre[i - 1] && canEmpty[i - 1] ? 1 : 0;
  for (let b = 1; b <= k; b++) {
    const len = clue[b - 1];
    const row = b * stride;
    const prev = (b - 1) * stride;
    for (let i = 1; i <= n; i++) {
      let v = 0;
      if (pre[row + i - 1] && canEmpty[i - 1]) v = 1;
      const s = i - len;
      if (s >= 0 && rangeFillable(s, i)) {
        if (s === 0) {
          if (pre[prev]) v = 1;
        } else if (pre[prev + s - 1] && canEmpty[s - 1]) {
          v = 1;
        }
      }
      pre[row + i] = v;
    }
  }

  const suf = new Uint8Array((k + 1) * stride);
  suf[k * stride + n] = 1;
  for (let i = n - 1; i >= 0; i--) {
    suf[k * stride + i] = suf[k * stride + i + 1] && canEmpty[i] ? 1 : 0;
  }
  for (let b = k - 1; b >= 0; b--) {
    const len = clue[b];
    const row = b * stride;
    const next = (b + 1) * stride;
    for (let i = n - 1; i >= 0; i--) {
      let v = 0;
      if (suf[row + i + 1] && canEmpty[i]) v = 1;
      const e = i + len;
      if (e <= n && rangeFillable(i, e)) {
        if (e === n) {
          if (suf[next + n]) v = 1;
        } else if (canEmpty[e] && suf[next + e + 1]) {
          v = 1;
        }
      }
      suf[row + i] = v;
    }
  }

  if (!pre[k * stride + n]) return null;

  const cnt = new Float64Array((k + 1) * stride);
  cnt[0] = 1;
  for (let i = 1; i <= n; i++) cnt[i] = canEmpty[i - 1] ? cnt[i - 1] : 0;
  for (let b = 1; b <= k; b++) {
    const len = clue[b - 1];
    const row = b * stride;
    const prev = (b - 1) * stride;
    for (let i = 1; i <= n; i++) {
      let v = 0;
      if (canEmpty[i - 1]) v += cnt[row + i - 1];
      const s = i - len;
      if (s >= 0 && rangeFillable(s, i)) {
        if (s === 0) v += cnt[prev];
        else if (canEmpty[s - 1]) v += cnt[prev + s - 1];
      }
      cnt[row + i] = v > cap ? cap + 1 : v;
    }
  }
  const count = cnt[k * stride + n] > cap ? cap + 1 : cnt[k * stride + n];

  const forced = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    let possEmpty = 0;
    if (canEmpty[p]) {
      for (let b = 0; b <= k; b++) {
        if (pre[b * stride + p] && suf[b * stride + p + 1]) {
          possEmpty = 1;
          break;
        }
      }
    }
    let possFill = 0;
    if (canFill[p]) {
      for (let b = 0; b < k && !possFill; b++) {
        const len = clue[b];
        const sMin = Math.max(0, p - len + 1);
        const sMax = Math.min(p, n - len);
        for (let s = sMin; s <= sMax; s++) {
          const e = s + len;
          if (!rangeFillable(s, e)) continue;
          const beforeOk = s === 0 ? !!pre[b * stride] : !!(pre[b * stride + s - 1] && canEmpty[s - 1]);
          if (!beforeOk) continue;
          const afterOk = e === n ? !!suf[(b + 1) * stride + n] : !!(canEmpty[e] && suf[(b + 1) * stride + e + 1]);
          if (afterOk) {
            possFill = 1;
            break;
          }
        }
      }
    }
    if (!possEmpty && !possFill) return null; // unreachable when consistent
    if (!possEmpty) forced[p] = FILLED;
    else if (!possFill) forced[p] = EMPTY;
    else forced[p] = UNKNOWN;
  }
  return { forced, count };
}

// ------------------------------------------------------------ propagation
//
// Dirty-line queue: only lines touched by a change are re-solved.
// rowCount / colCount cache each line's placement count (cap COUNT_CAP)
// as of its last solve; at a fixed point every count is current.

interface PropCtx {
  rowCount: Int32Array;
  colCount: Int32Array;
  rowQ: number[];
  colQ: number[];
  rowInQ: Uint8Array;
  colInQ: Uint8Array;
}

function newPropCtx(pz: Puzzle): PropCtx {
  return {
    rowCount: new Int32Array(pz.H).fill(1),
    colCount: new Int32Array(pz.W).fill(1),
    rowQ: [],
    colQ: [],
    rowInQ: new Uint8Array(pz.H),
    colInQ: new Uint8Array(pz.W),
  };
}

function propagate(
  grid: Uint8Array[],
  pz: Puzzle,
  ctx: PropCtx,
  dirtyRows: number[],
  dirtyCols: number[],
): boolean {
  const line = new Uint8Array(Math.max(pz.W, pz.H));
  for (const r of dirtyRows) {
    if (!ctx.rowInQ[r]) {
      ctx.rowInQ[r] = 1;
      ctx.rowQ.push(r);
    }
  }
  for (const c of dirtyCols) {
    if (!ctx.colInQ[c]) {
      ctx.colInQ[c] = 1;
      ctx.colQ.push(c);
    }
  }
  while (ctx.rowQ.length > 0 || ctx.colQ.length > 0) {
    while (ctx.rowQ.length > 0) {
      const r = ctx.rowQ.pop() as number;
      ctx.rowInQ[r] = 0;
      const row = grid[r];
      const res = solveLine(row, pz.rowClues[r], COUNT_CAP);
      if (res === null) return false;
      ctx.rowCount[r] = res.count;
      for (let c = 0; c < pz.W; c++) {
        if (res.forced[c] !== UNKNOWN && row[c] === UNKNOWN) {
          row[c] = res.forced[c];
          if (!ctx.colInQ[c]) {
            ctx.colInQ[c] = 1;
            ctx.colQ.push(c);
          }
        }
      }
    }
    while (ctx.colQ.length > 0) {
      const c = ctx.colQ.pop() as number;
      ctx.colInQ[c] = 0;
      for (let r = 0; r < pz.H; r++) line[r] = grid[r][c];
      const col = line.subarray(0, pz.H);
      const res = solveLine(col, pz.colClues[c], COUNT_CAP);
      if (res === null) return false;
      ctx.colCount[c] = res.count;
      for (let r = 0; r < pz.H; r++) {
        if (res.forced[r] !== UNKNOWN && grid[r][c] === UNKNOWN) {
          grid[r][c] = res.forced[r];
          if (!ctx.rowInQ[r]) {
            ctx.rowInQ[r] = 1;
            ctx.rowQ.push(r);
          }
        }
      }
    }
  }
  return true;
}

function isComplete(grid: Uint8Array[], pz: Puzzle): boolean {
  for (let r = 0; r < pz.H; r++) {
    for (let c = 0; c < pz.W; c++) {
      if (grid[r][c] === UNKNOWN) return false;
    }
  }
  return true;
}

function cloneGrid(grid: Uint8Array[]): Uint8Array[] {
  return grid.map((row) => Uint8Array.from(row));
}

// ------------------------------------------------- placement enumeration
//
// Every placement of one line consistent with the known cells, as full
// line assignments, in deterministic order (block starts ascending).
// Stops after `limit` placements.

function enumeratePlacements(line: Uint8Array, clue: number[], limit: number): Uint8Array[] {
  const n = line.length;
  const k = clue.length;
  const out: Uint8Array[] = [];
  const cur = new Uint8Array(n).fill(EMPTY);
  const suffixMin = new Int32Array(k + 1);
  for (let b = k - 1; b >= 0; b--) {
    suffixMin[b] = suffixMin[b + 1] + clue[b] + (b + 1 < k ? 1 : 0);
  }
  const rec = (b: number, pos: number): void => {
    if (out.length >= limit) return;
    if (b === k) {
      for (let i = pos; i < n; i++) {
        if (line[i] === FILLED) return;
        cur[i] = EMPTY;
      }
      out.push(Uint8Array.from(cur));
      return;
    }
    const len = clue[b];
    const lastStart = n - suffixMin[b];
    for (let s = pos; s <= lastStart; s++) {
      let ok = true;
      for (let i = pos; i < s; i++) {
        if (line[i] === FILLED) {
          ok = false;
          break;
        }
        cur[i] = EMPTY;
      }
      if (!ok) break;
      for (let i = s; i < s + len; i++) {
        if (line[i] === EMPTY) {
          ok = false;
          break;
        }
        cur[i] = FILLED;
      }
      if (!ok) continue;
      if (s + len < n) {
        if (line[s + len] === FILLED) continue;
        cur[s + len] = EMPTY;
      }
      rec(b + 1, s + len + 1);
      if (out.length >= limit) return;
    }
  };
  rec(0, 0);
  return out;
}

// ---------------------------------------------------------------- probing
//
// Singleton arc consistency: for each unknown cell, try both values with
// full propagation; a value that contradicts forces the other value.
// Applied in rounds until a round forces nothing (or the node budget
// runs out). Deterministic: fixed row-major order, work-based budget.

interface ProbeOutcome {
  contra: boolean;
  forced: number;
  exhausted: boolean;
}

function probeRound(grid: Uint8Array[], pz: Puzzle, ctx: PropCtx, st: SearchState): ProbeOutcome {
  let forced = 0;
  for (let r = 0; r < pz.H; r++) {
    for (let c = 0; c < pz.W; c++) {
      if (grid[r][c] !== UNKNOWN) continue;
      let okF = false;
      let okE = false;
      for (const v of [FILLED, EMPTY]) {
        if (st.nodesLeft <= 0) return { contra: false, forced, exhausted: true };
        st.nodesLeft--;
        st.nodesUsed++;
        const child = cloneGrid(grid);
        const cctx = newPropCtx(pz);
        cctx.rowCount.set(ctx.rowCount);
        cctx.colCount.set(ctx.colCount);
        child[r][c] = v;
        if (propagate(child, pz, cctx, [r], [c])) {
          if (v === FILLED) okF = true;
          else okE = true;
        }
      }
      if (!okF && !okE) return { contra: true, forced, exhausted: false };
      if (!okF) {
        grid[r][c] = EMPTY;
        forced++;
        if (!propagate(grid, pz, ctx, [r], [c])) return { contra: true, forced, exhausted: false };
      } else if (!okE) {
        grid[r][c] = FILLED;
        forced++;
        if (!propagate(grid, pz, ctx, [r], [c])) return { contra: true, forced, exhausted: false };
      }
    }
  }
  return { contra: false, forced, exhausted: false };
}

function countUnknown(grid: Uint8Array[], pz: Puzzle): number {
  let unk = 0;
  for (let r = 0; r < pz.H; r++) {
    for (let c = 0; c < pz.W; c++) {
      if (grid[r][c] === UNKNOWN) unk++;
    }
  }
  return unk;
}

function probeToFixpoint(
  grid: Uint8Array[],
  pz: Puzzle,
  ctx: PropCtx,
  st: SearchState,
  maxRounds: number,
): boolean {
  for (let round = 0; round < maxRounds; round++) {
    const res = probeRound(grid, pz, ctx, st);
    if (res.contra) return false;
    if (res.exhausted) return true; // out of budget: keep partial progress
    if (res.forced === 0) return true;
    if (isComplete(grid, pz)) return true;
    // Diminishing returns on a mostly-unknown grid: probing grinds
    // without progress there, so stop and save the time.
    if (res.forced < 20 && countUnknown(grid, pz) > 1000) return true;
  }
  return true;
}

// ------------------------------------------------------------------ search

interface SearchState {
  nodesLeft: number;
  nodesUsed: number;
}

function pickBranchLine(
  grid: Uint8Array[],
  pz: Puzzle,
  ctx: PropCtx,
): { isRow: boolean; index: number; count: number } | null {
  let best: { isRow: boolean; index: number; count: number } | null = null;
  for (let r = 0; r < pz.H; r++) {
    let unknown = 0;
    for (let c = 0; c < pz.W; c++) if (grid[r][c] === UNKNOWN) unknown++;
    if (unknown === 0) continue;
    const count = ctx.rowCount[r];
    if (count > 1 && (best === null || count < best.count)) {
      best = { isRow: true, index: r, count };
      if (count === 2) return best;
    }
  }
  for (let c = 0; c < pz.W; c++) {
    let unknown = 0;
    for (let r = 0; r < pz.H; r++) if (grid[r][c] === UNKNOWN) unknown++;
    if (unknown === 0) continue;
    const count = ctx.colCount[c];
    if (count > 1 && (best === null || count < best.count)) {
      best = { isRow: false, index: c, count };
      if (count === 2) return best;
    }
  }
  return best;
}

function dfs(grid: Uint8Array[], pz: Puzzle, ctx: PropCtx, st: SearchState): boolean {
  const allRows: number[] = [];
  const allCols: number[] = [];
  for (let r = 0; r < pz.H; r++) allRows.push(r);
  for (let c = 0; c < pz.W; c++) allCols.push(c);
  return dfsWithDirty(grid, pz, ctx, st, allRows, allCols, 0);
}

function dfsWithDirty(
  grid: Uint8Array[],
  pz: Puzzle,
  ctx: PropCtx,
  st: SearchState,
  dirtyR: number[],
  dirtyC: number[],
  depth: number,
): boolean {
  if (st.nodesLeft <= 0) return false;
  st.nodesLeft--;
  st.nodesUsed++;
  if (!propagate(grid, pz, ctx, dirtyR, dirtyC)) return false;
  if (isComplete(grid, pz)) return true;
  // Probing only at the root: probing inside the search is far too
  // expensive on mostly-unknown grids. A dozen rounds max; the
  // fixpoint loop also stops early on diminishing returns.
  const probeRounds = depth === 0 ? 12 : 0;
  if (probeRounds > 0) {
    if (!probeToFixpoint(grid, pz, ctx, st, probeRounds)) return false;
    if (isComplete(grid, pz)) return true;
  }
  if (st.nodesLeft <= 0) return false;
  // Hopeless branch guard: DFS cannot crack a grid that is still mostly
  // unknown within any affordable node budget, so do not burn time on it.
  if (countUnknown(grid, pz) > 600) return false;

  const branch = pickBranchLine(grid, pz, ctx);
  if (branch !== null && branch.count <= COUNT_CAP) {
    const line = new Uint8Array(branch.isRow ? pz.W : pz.H);
    if (branch.isRow) {
      for (let c = 0; c < pz.W; c++) line[c] = grid[branch.index][c];
    } else {
      for (let r = 0; r < pz.H; r++) line[r] = grid[r][branch.index];
    }
    const clue = branch.isRow ? pz.rowClues[branch.index] : pz.colClues[branch.index];
    const placements = enumeratePlacements(line, clue, COUNT_CAP);
    for (const pl of placements) {
      if (st.nodesLeft <= 0) return false;
      const child = cloneGrid(grid);
      const childCtx = newPropCtx(pz);
      childCtx.rowCount.set(ctx.rowCount);
      childCtx.colCount.set(ctx.colCount);
      const dR: number[] = [];
      const dC: number[] = [];
      if (branch.isRow) {
        for (let c = 0; c < pz.W; c++) {
          if (child[branch.index][c] !== pl[c]) {
            child[branch.index][c] = pl[c];
            dC.push(c);
          }
        }
        dR.push(branch.index);
      } else {
        for (let r = 0; r < pz.H; r++) {
          if (child[r][branch.index] !== pl[r]) {
            child[r][branch.index] = pl[r];
            dR.push(r);
          }
        }
        dC.push(branch.index);
      }
      if (dfsWithDirty(child, pz, childCtx, st, dR, dC, depth + 1)) {
        for (let r = 0; r < pz.H; r++) grid[r].set(child[r]);
        return true;
      }
    }
    return false;
  }

  let cell: { r: number; c: number } | null = null;
  if (branch !== null) {
    if (branch.isRow) {
      for (let c = 0; c < pz.W; c++) {
        if (grid[branch.index][c] === UNKNOWN) {
          cell = { r: branch.index, c };
          break;
        }
      }
    } else {
      for (let r = 0; r < pz.H; r++) {
        if (grid[r][branch.index] === UNKNOWN) {
          cell = { r, c: branch.index };
          break;
        }
      }
    }
  }
  if (cell === null) {
    outer: for (let r = 0; r < pz.H; r++) {
      for (let c = 0; c < pz.W; c++) {
        if (grid[r][c] === UNKNOWN) {
          cell = { r, c };
          break outer;
        }
      }
    }
  }
  if (cell === null) return false;
  for (const v of [FILLED, EMPTY]) {
    if (st.nodesLeft <= 0) return false;
    const child = cloneGrid(grid);
    const childCtx = newPropCtx(pz);
    childCtx.rowCount.set(ctx.rowCount);
    childCtx.colCount.set(ctx.colCount);
    child[cell.r][cell.c] = v;
    if (dfsWithDirty(child, pz, childCtx, st, [cell.r], [cell.c], depth + 1)) {
      for (let r = 0; r < pz.H; r++) grid[r].set(child[r]);
      return true;
    }
  }
  return false;
}

// ------------------------------------------------------------------- solve

function solvePuzzle(pz: Puzzle): { grid: Uint8Array[]; nodesUsed: number; budget: number } {
  const grid: Uint8Array[] = [];
  for (let r = 0; r < pz.H; r++) grid.push(new Uint8Array(pz.W).fill(UNKNOWN));
  const cells = pz.W * pz.H;
  // Node budget: one node per DFS node or per probe trial. It caps work,
  // never wall time, so two runs stay byte-identical.
  const budget = Math.max(30000, Math.min(100000, Math.floor(40 * cells)));
  const st: SearchState = { nodesLeft: budget, nodesUsed: 0 };
  const ctx = newPropCtx(pz);
  dfs(grid, pz, ctx, st);
  return { grid, nodesUsed: st.nodesUsed, budget };
}

// -------------------------------------------------------------------- main

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const ids = fs
    .readdirSync(inputDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const id of ids) {
    const puzzlePath = path.join(inputDir, id, "puzzle.txt");
    if (!fs.existsSync(puzzlePath)) continue;
    const pz = parsePuzzle(id, fs.readFileSync(puzzlePath, "utf8"));
    const { grid } = solvePuzzle(pz);
    const outDir = path.join(outputDir, id);
    fs.mkdirSync(outDir, { recursive: true });
    const lines: string[] = [];
    for (let r = 0; r < pz.H; r++) {
      let s = "";
      for (let c = 0; c < pz.W; c++) s += grid[r][c] === FILLED ? "#" : ".";
      lines.push(s);
    }
    fs.writeFileSync(path.join(outDir, "solution.txt"), lines.join("\n") + "\n", "utf8");
  }
}

main();
