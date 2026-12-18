import type { RoundResult } from '../game/round';

const GENERAL = [
  'Real models never see words. Text is split into tokens, often pieces of words, and each token becomes a list of numbers.',
  'A model writes one token at a time. Each new token is picked using everything written so far, then the loop runs again.',
  'Attention is how a model decides which earlier tokens matter for the next one. Loading the right prompt words is your version of it.',
  'The context window is everything a model can see at once: the prompt, its own reasoning, and tool results all share the space.',
  'At every step a real model scores every token it knows and gets a probability for each. Your four lanes are a tiny version of that list.',
  'Thinking before answering works for real models too. Reasoning written into context makes the right next token more likely.',
  'A model has no memory between requests. What is not in the context window does not exist for it.',
  'Concepts inside a model are patterns of activation that overlap with related ones. That is why one idea pulls in its neighbours.',
];

const AFTER_HALLUCINATION =
  'A model that lacks the right facts still has to pick a token. A fluent wrong answer is called a hallucination, and it costs more trust than saying less.';
const AFTER_MISSED =
  'The best tokens stayed locked because their concepts never made it into context. Real models answer better when the right information is in view.';
const AFTER_WASTE =
  'Off-topic context is not free. It takes up room, and real models can get pulled off course by irrelevant text in the prompt.';
const AFTER_TIMEOUT =
  'Every token takes compute time. Faster hardware means more tokens per second, so there is room for more thinking before the user gives up.';

/** Picks a short lesson that matches what went wrong, or a general fact when nothing did. */
export function tipFor(result: RoundResult, roll: number): string {
  if (result.output.some((t) => t.quality === 'timeout')) return AFTER_TIMEOUT;
  if (result.hallucinations > 0) return AFTER_HALLUCINATION;
  if (result.missed.length > 0) return AFTER_MISSED;
  if (result.wasted.length > 1) return AFTER_WASTE;
  return GENERAL[Math.floor(roll * GENERAL.length)];
}
