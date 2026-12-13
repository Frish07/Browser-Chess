// 0x88 board: each rank uses indices 0–7 of a 16-square row.
export const WHITE = 1;
export const BLACK = -1;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

const knightSteps = [-33, -31, -18, -14, 14, 18, 31, 33];
const bishopSteps = [-17, -15, 15, 17];
const rookSteps = [-16, -1, 1, 16];
const kingSteps = [...bishopSteps, ...rookSteps];
const directions = [[], [], knightSteps, bishopSteps, rookSteps, kingSteps, kingSteps];
const promotions = [QUEEN, ROOK, BISHOP, KNIGHT];
const castlingRights = { 0: 2, 4: 3, 7: 1, 112: 8, 116: 12, 119: 4 };
const pieceLetters = ' pnbrqk';
export const squares = Array.from({ length: 64 }, (_, i) => (i >> 3) * 16 + (i & 7));

export function squareName(square) {
  return 'abcdefgh'[square & 7] + ((square >> 4) + 1);
}

export function fromFen(fen) {
  const [placement, turn, rights, ep, halfmove = '0'] = fen.split(' ');
  const board = new Int8Array(128);
  const kings = {};

  placement.split('/').forEach((row, index) => {
    let square = (7 - index) * 16;
    for (const char of row) {
      if (char >= '1' && char <= '8') {
        square += Number(char);
        continue;
      }
      const piece = pieceLetters.indexOf(char.toLowerCase());
      const side = char === char.toUpperCase() ? WHITE : BLACK;
      if (piece === KING) kings[side] = square;
      board[square++] = side * piece;
    }
  });

  return {
    board,
    turn: turn === 'w' ? WHITE : BLACK,
    rights: [...rights].reduce((mask, char) => mask | ({ K: 1, Q: 2, k: 4, q: 8 }[char] ?? 0), 0),
    ep: ep === '-' ? -1 : (Number(ep[1]) - 1) * 16 + 'abcdefgh'.indexOf(ep[0]),
    halfmove: Number(halfmove),
    kings,
  };
}

export function initialPosition() {
  return fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
}

function isAttacked(board, square, by) {
  for (const offset of [-1, 1]) {
    if (board[square - 16 * by + offset] === by * PAWN) return true;
  }
  for (const step of knightSteps) {
    if (!((square + step) & 0x88) && board[square + step] === by * KNIGHT) return true;
  }
  for (const step of kingSteps) {
    const slider = bishopSteps.includes(step) ? BISHOP : ROOK;
    for (let target = square + step; !(target & 0x88); target += step) {
      const piece = board[target] * by;
      if (!piece) continue;
      if (piece === slider || piece === QUEEN || (piece === KING && target === square + step)) return true;
      break;
    }
  }
  return false;
}

export function inCheck(position, side = position.turn) {
  return isAttacked(position.board, position.kings[side], -side);
}

function candidateMoves(position) {
  const { board, turn, rights, ep } = position;
  const moves = [];
  const pushPawn = (from, to, enPassant = false) => {
    if ((to >> 4) === (turn === WHITE ? 7 : 0)) {
      for (const promotion of promotions) moves.push({ from, to, promotion });
    } else {
      moves.push(enPassant ? { from, to, enPassant } : { from, to });
    }
  };

  for (const from of squares) {
    const piece = board[from] * turn;
    if (piece <= 0) continue;

    if (piece === PAWN) {
      const forward = 16 * turn;
      const ahead = from + forward;
      if (!(ahead & 0x88) && !board[ahead]) {
        pushPawn(from, ahead);
        if ((from >> 4) === (turn === WHITE ? 1 : 6) && !board[ahead + forward]) {
          pushPawn(from, ahead + forward);
        }
      }
      for (const offset of [-1, 1]) {
        const to = ahead + offset;
        if (to & 0x88) continue;
        if (board[to] * turn < 0) pushPawn(from, to);
        else if (to === ep) pushPawn(from, to, true);
      }
      continue;
    }

    for (const step of directions[piece]) {
      for (let to = from + step; !(to & 0x88); to += step) {
        if (board[to] * turn > 0) break;
        moves.push({ from, to });
        if (board[to] || piece === KING || piece === KNIGHT) break;
      }
    }

    if (piece === KING && (rights & (turn === WHITE ? 3 : 12)) && !inCheck(position)) {
      const kingSide = turn === WHITE ? 1 : 4;
      const queenSide = kingSide << 1;
      if ((rights & kingSide) && board[from + 3] === turn * ROOK &&
          !board[from + 1] && !board[from + 2] &&
          !isAttacked(board, from + 1, -turn)) {
        moves.push({ from, to: from + 2, castle: 1 });
      }
      if ((rights & queenSide) && board[from - 4] === turn * ROOK &&
          !board[from - 1] && !board[from - 2] && !board[from - 3] &&
          !isAttacked(board, from - 1, -turn)) {
        moves.push({ from, to: from - 2, castle: -1 });
      }
    }
  }
  return moves;
}

export function play(position, move) {
  const { from, to, promotion, enPassant, castle } = move;
  const { turn } = position;
  const board = position.board.slice();
  const piece = Math.abs(board[from]);
  const capture = board[to] || enPassant;
  let kings = position.kings;

  board[to] = promotion ? promotion * turn : board[from];
  board[from] = 0;
  if (enPassant) board[to - turn * 16] = 0;
  if (castle) {
    board[from + castle] = turn * ROOK;
    board[from + (castle === 1 ? 3 : -4)] = 0;
  }
  if (piece === KING) kings = { ...kings, [turn]: to };

  return {
    board,
    turn: -turn,
    rights: position.rights & ~(castlingRights[from] | castlingRights[to]),
    ep: piece === PAWN && Math.abs(from - to) === 32 ? (from + to) / 2 : -1,
    halfmove: piece === PAWN || capture ? 0 : position.halfmove + 1,
    kings,
  };
}

export function legalMoves(position) {
  return candidateMoves(position).filter(move => !inCheck(play(position, move), position.turn));
}

export function positionKey(position, moves) {
  const ep = position.ep >= 0 && moves.some(move => move.enPassant) ? position.ep : -1;
  // Encode all 13 possible square contents distinctly.
  return squares.map(square => String.fromCharCode(103 + position.board[square])).join('') +
    '/' + position.turn + '/' + position.rights + '/' + ep;
}

export function insufficientMaterial(position) {
  const bishops = [];
  let knights = 0;
  for (const square of squares) {
    const piece = Math.abs(position.board[square]);
    if (piece === KNIGHT) knights++;
    else if (piece === BISHOP) bishops.push((square + (square >> 4)) & 1);
    else if (piece && piece !== KING) return false;
  }
  if (knights) return knights === 1 && bishops.length === 0;
  return bishops.every(color => color === bishops[0]);
}

export function outcome(position, moves, repetitions) {
  if (!moves.length) {
    return inCheck(position) ? { type: 'mate', winner: -position.turn } : { type: 'stalemate' };
  }
  if (insufficientMaterial(position)) return { type: 'material' };
  if (position.halfmove >= 100) return { type: 'fifty' };
  if (repetitions >= 3) return { type: 'repetition' };
  return null;
}

export function sameMove(left, right) {
  return Boolean(left && right && left.from === right.from && left.to === right.to &&
    left.promotion === right.promotion);
}
