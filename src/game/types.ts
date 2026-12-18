export type NodeId = string;

/** 2: the answer needs this concept. 1: on topic. 0: off topic. */
export type Relevance = 0 | 1 | 2;

export interface ConceptNode {
  id: NodeId;
  label: string;
  rel: Relevance;
  links: NodeId[];
}

export interface PromptToken {
  text: string;
  /** The concept this word activates when loaded. Words without one are filler. */
  seed?: NodeId;
}

/** One step of the answer. The best token is only offered when all of needs are active. */
export interface Slot {
  best: string;
  needs: NodeId[];
  ok: string;
  bad: string[];
}

export interface Level {
  id: string;
  tier: number;
  kind: string;
  prompt: PromptToken[];
  nodes: Record<NodeId, ConceptNode>;
  answer: Slot[];
}

export const MAX_TIER = 5;
