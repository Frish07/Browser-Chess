import {
  PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, inCheck, insufficientMaterial,
  legalMoves, play, positionKey, sameMove, squares,
} from './chess.mjs';

const values = [0, 100, 320, 335, 500, 930, 0];
const limits = {
  easy: { depth: 1, time: 160, noise: 170 },
  normal: { depth: 2, time: 350, noise: 15 },
  hard: { depth: 4, time: 650, noise: 0 },
  expert: { depth: 6, time: 1450, noise: 0 },
};
const mate = 30_000;
const timedOut = Symbol('Search timed out');

function evaluate({ board, turn }) {
  let score = 0;
  let phase = 0;
  for (const square of squares) {
    const piece = Math.abs(board[square]);
    if (piece >= KNIGHT && piece <= QUEEN) phase += values[piece];
  }
  for (const square of squares) {
    const side = Math.sign(board[square]);
    if (!side) continue;
    const piece = board[square] * side;
    const file = square & 7;
    const rank = square >> 4;
    const relativeRank = side === 1 ? rank : 7 - rank;
    const center = 7 - Math.abs(3.5 - file) - Math.abs(3.5 - rank);
    let bonus = 0;

    switch (piece) {
      case PAWN:
        bonus = relativeRank * 8 + center * 4;
        break;
      case KNIGHT:
        bonus = center * 12 - (relativeRank === 0 ? 14 : 0);
        break;
      case BISHOP:
        bonus = center * 6 - (relativeRank === 0 ? 12 : 0);
        break;
      case ROOK:
        bonus = relativeRank === 6 ? 19 : 0;
        break;
      case QUEEN:
        bonus = center * 3 - (relativeRank > 2 && phase > 5000 ? 15 : 0);
        break;
      case KING:
        bonus = phase < 2250 ? center * 9 : -center * 8 + (file === 6 && relativeRank === 0 ? 24 : 0);
        break;
    }

    score += side * (values[piece] + bonus);
  }
  return score * turn;
}

function movePriority(position, move, previousBest) {
  if (sameMove(move, previousBest)) return 50_000;
  const victim = move.enPassant ? PAWN : Math.abs(position.board[move.to]);
  const attacker = Math.abs(position.board[move.from]);
  return (victim ? 8000 + values[victim] * 8 - (values[attacker] || 2000) : 0) +
    (move.promotion ? 5000 + values[move.promotion] : 0) + (move.castle ? 100 : 0);
}

function order(position, moves, previousBest) {
  return moves.sort((a, b) => movePriority(position, b, previousBest) - movePriority(position, a, previousBest));
}

export function chooseMove(position, level, history = []) {
  const settings = limits[level] ?? limits.normal;
  const start = performance.now();
  const rootMoves = order(position, legalMoves(position));
  if (rootMoves.length <= 1) return rootMoves[0] ?? null;

  const seen = new Map();
  for (const key of history) seen.set(key, (seen.get(key) ?? 0) + 1);
  let visited = 0;

  function search(current, depth, alpha, beta, ply, quietDepth) {
    if ((++visited & 63) === 0 && performance.now() - start > settings.time) throw timedOut;
    const moves = legalMoves(current);
    const checked = inCheck(current);
    if (!moves.length) return checked ? -mate + ply : 0;
    if (current.halfmove >= 100 || insufficientMaterial(current)) return 0;
    const key = positionKey(current, moves);
    const count = (seen.get(key) ?? 0) + 1;
    if (count >= 3) return 0;

    let candidates = moves;
    if (depth <= 0) {
      const score = evaluate(current);
      if (!quietDepth) return score;
      if (!checked) {
        if (score >= beta) return score;
        alpha = Math.max(alpha, score);
        candidates = moves.filter(move => current.board[move.to] || move.enPassant || move.promotion);
      }
    }

    seen.set(key, count);
    try {
      for (const move of order(current, candidates)) {
        const score = -search(play(current, move), depth - 1, -beta, -alpha, ply + 1,
          depth <= 0 ? quietDepth - 1 : quietDepth);
        if (score >= beta) return score;
        alpha = Math.max(alpha, score);
      }
      return alpha;
    } finally {
      if (count === 1) seen.delete(key);
      else seen.set(key, count - 1);
    }
  }

  const noise = new Map(rootMoves.map(move => [move, (Math.random() - 0.5) * settings.noise]));
  let best = rootMoves[0];
  for (let depth = 1; depth <= settings.depth; depth++) {
    let top = -Infinity;
    let candidate = best;
    try {
      for (const move of order(position, rootMoves, best)) {
        const variation = noise.get(move);
        const score = -search(play(position, move), depth - 1, -mate, variation - top,
          1, level === 'easy' ? 0 : 3) + variation;
        if (score > top) {
          top = score;
          candidate = move;
        }
      }
      best = candidate;
      if (top > mate - 100 || performance.now() - start >= settings.time) break;
    } catch (error) {
      if (error !== timedOut) throw error;
      break;
    }
  }
  return best;
}
