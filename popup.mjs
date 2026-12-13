import {
  WHITE, BLACK, KING, initialPosition, inCheck, legalMoves, outcome, play,
  positionKey, sameMove, squareName, squares,
} from './chess.mjs';

const $ = id => document.getElementById(id);
const board = $('board');
const side = $('side');
const level = $('level');
const promotion = $('promotion');
const glyphs = ['', '♟', '♞', '♝', '♜', '♛', '♚'];
const names = ['', 'пешка', 'конь', 'слон', 'ладья', 'ферзь', 'король'];
const storageKey = 'browser-chess-v1';
const whiteView = Array.from({ length: 64 }, (_, i) => (7 - (i >> 3)) * 16 + (i & 7));
const blackView = [...whiteView].reverse();
const cells = new Map();
const arrowSteps = { ArrowUp: -8, ArrowDown: 8, ArrowLeft: -1, ArrowRight: 1 };

let player = WHITE;
let reversed = false;
let difficulty = 'normal';
let position;
let available;
let history;
let records;
let result;
let selection = null;
let focusSquare = 0;
let view;
let worker = null;

function refreshPosition() {
  available = legalMoves(position);
  const key = positionKey(position, available);
  history.push(key);
  result = outcome(position, available, history.filter(item => item === key).length);
}

function resetPosition() {
  position = initialPosition();
  history = [];
  records = [];
  selection = null;
  refreshPosition();
}

function applyMove(move) {
  records.push(move);
  position = play(position, move);
  selection = null;
  refreshPosition();
}

async function restore() {
  resetPosition();
  try {
    const saved = (await browser.storage.local.get(storageKey))[storageKey];
    if (!saved) return;
    player = saved.player === BLACK ? BLACK : WHITE;
    reversed = saved.reversed === true;
    if (Array.from(level.options).some(option => option.value === saved.difficulty)) {
      difficulty = saved.difficulty;
    }
    if (Array.isArray(saved.records)) {
      for (const record of saved.records) {
        const move = available.find(candidate => sameMove(candidate, record));
        if (!move || result) break;
        applyMove(move);
      }
    }
  } catch (error) {
    console.error('Could not restore chess game', error);
  }
}

function save() {
  browser.storage.local.set({
    [storageKey]: { player, reversed, difficulty, records },
  }).catch(error => console.error('Could not save chess game', error));
}

function element(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

function decoratePiece(node, piece) {
  node.className = piece > 0 ? 'piece white' : 'piece';
  node.textContent = glyphs[Math.abs(piece)];
  node.setAttribute('aria-hidden', 'true');
}

function setFocus(square) {
  cells.get(focusSquare).button.tabIndex = -1;
  focusSquare = square;
  const { button } = cells.get(square);
  button.tabIndex = 0;
  button.focus({ preventScroll: true });
}

for (const square of squares) {
  const button = element('button', 'cell');
  button.type = 'button';
  button.tabIndex = square === focusSquare ? 0 : -1;
  const piece = element('span', 'piece');
  const rank = element('span', 'rank');
  const file = element('span', 'file');
  rank.setAttribute('aria-hidden', 'true');
  file.setAttribute('aria-hidden', 'true');
  button.append(piece, rank, file);
  button.addEventListener('click', () => {
    setFocus(square);
    selectSquare(square);
  });
  button.addEventListener('keydown', event => {
    const step = arrowSteps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const index = view.indexOf(square);
    const next = index + step;
    if (next < 0 || next >= 64) return;
    if (Math.abs(step) === 1 && (next >> 3) !== (index >> 3)) return;
    setFocus(view[next]);
  });
  cells.set(square, { button, piece, rank, file });
}

function render() {
  const nextView = (player === BLACK) !== reversed ? blackView : whiteView;
  if (nextView !== view) {
    view = nextView;
    board.replaceChildren(...view.map(square => cells.get(square).button));
  }
  const targets = new Set(available.filter(move => move.from === selection).map(move => move.to));
  const last = records.at(-1);
  const check = inCheck(position);
  const checkedSquare = check ? position.kings[position.turn] : -1;

  view.forEach((square, index) => {
    const { button, piece, rank, file } = cells.get(square);
    const notation = squareName(square);
    const value = position.board[square];
    const target = targets.has(square);
    button.classList.toggle('light', Boolean((square + (square >> 4)) & 1));
    button.classList.toggle('last', last?.from === square || last?.to === square);
    button.classList.toggle('selected', selection === square);
    button.classList.toggle('target', target);
    button.classList.toggle('capture', target && Boolean(value));
    button.classList.toggle('check', checkedSquare === square && Math.abs(value) === KING);
    const description = value ? (value > 0 ? 'белые, ' : 'чёрные, ') + names[Math.abs(value)] : 'пусто';
    const hint = target ? ', доступный ход' : checkedSquare === square ? ', шах' : '';
    button.setAttribute('aria-label', notation + ', ' + description + hint);
    button.setAttribute('aria-pressed', String(selection === square));
    decoratePiece(piece, value);
    rank.textContent = index % 8 === 0 ? notation[1] : '';
    file.textContent = index >= 56 ? notation[0] : '';
  });

  const thinking = !result && position.turn !== player;
  $('status-bar').classList.toggle('thinking', thinking);
  $('turn-dot').className = 'turn-dot' + (result ? '' : position.turn === WHITE ? ' white' : ' black');
  $('move-number').textContent = 'Ход ' + Math.max(1, Math.ceil((records.length + (result ? 0 : 1)) / 2));
  let message = thinking ? 'Компьютер думает…' : check ? 'Ваш ход · шах' : 'Ваш ход';
  if (result?.type === 'mate') {
    message = result.winner === player ? 'Мат · вы победили' : 'Мат · компьютер победил';
  } else if (result) {
    message = ({
      stalemate: 'Пат · ничья',
      material: 'Ничья · недостаточно фигур',
      fifty: 'Ничья · правило 50 ходов',
      repetition: 'Ничья · троекратное повторение',
    })[result.type];
  }
  if ($('status').textContent !== message) $('status').textContent = message;
  $('flip').setAttribute('aria-pressed', String(reversed));
}

function commit(move) {
  applyMove(move);
  save();
  render();
  scheduleComputer();
}

function selectSquare(square) {
  if (result || position.turn !== player) return;
  const candidates = available.filter(move => move.from === selection && move.to === square);
  if (candidates.length > 1) {
    const buttons = candidates.map(move => {
      const button = element('button', 'promotion-piece');
      const piece = element('span', 'piece');
      button.type = 'button';
      button.setAttribute('aria-label', names[move.promotion]);
      decoratePiece(piece, move.promotion * player);
      button.append(piece);
      button.addEventListener('click', () => {
        promotion.close();
        commit(move);
      });
      return button;
    });
    $('promotion-choices').replaceChildren(...buttons);
    promotion.showModal();
  } else if (candidates.length === 1) {
    commit(candidates[0]);
  } else {
    selection = position.board[square] * player > 0 && selection !== square ? square : null;
    render();
  }
}

function stopComputer() {
  worker?.terminate();
  worker = null;
}

function scheduleComputer() {
  stopComputer();
  if (result || position.turn === player) return;
  const active = new Worker(new URL('./engine-worker.mjs', import.meta.url), { type: 'module' });
  worker = active;

  function finish(chosen) {
    if (worker !== active) return;
    const move = available.find(candidate => sameMove(candidate, chosen)) ?? available[0];
    stopComputer();
    if (move) commit(move);
  }

  active.onmessage = ({ data }) => finish(data);
  active.onerror = event => {
    console.error('Chess worker failed', event.message);
    finish(null);
  };
  active.postMessage({ position, level: difficulty, history });
}

function startNewGame() {
  stopComputer();
  resetPosition();
  save();
  render();
  scheduleComputer();
}

await restore();
side.value = String(player);
level.value = difficulty;
side.addEventListener('change', () => {
  player = Number(side.value);
  startNewGame();
});
level.addEventListener('change', () => {
  difficulty = level.value;
  save();
  scheduleComputer();
});
$('restart').addEventListener('click', startNewGame);
$('flip').addEventListener('click', () => {
  reversed = !reversed;
  save();
  render();
});
$('cancel-promotion').addEventListener('click', () => promotion.close());
render();
scheduleComputer();
