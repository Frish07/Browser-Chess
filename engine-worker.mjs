import { chooseMove } from './engine.mjs';

self.onmessage = ({ data: { position, level, history } }) => {
  self.postMessage(chooseMove(position, level, history));
};
