import type { ConceptNode, Level, NodeId, PromptToken, Relevance, Slot } from '../game/types';

export type NodeSpec = [label: string, rel: Relevance, links?: string];
export type SlotSpec = [best: string, needs: string, ok: string, bad1: string, bad2: string];

const words = (s: string | undefined) => (s ? s.split(/\s+/).filter(Boolean) : []);

/**
 * Builds a level from a compact spec.
 *
 * In the prompt, {word} marks a word that activates the concept with the same
 * lowercase id, and {word:id} names the concept explicitly. Links are listed
 * once and work in both directions.
 */
export function level(
  id: string,
  tier: number,
  kind: string,
  prompt: string,
  nodeSpecs: Record<NodeId, NodeSpec>,
  slotSpecs: SlotSpec[],
): Level {
  const nodes: Record<NodeId, ConceptNode> = {};
  for (const [nodeId, [label, rel]] of Object.entries(nodeSpecs)) {
    nodes[nodeId] = { id: nodeId, label, rel, links: [] };
  }
  const mustExist = (nodeId: NodeId, where: string) => {
    if (!nodes[nodeId]) throw new Error(id + ': unknown concept "' + nodeId + '" in ' + where);
  };
  for (const [nodeId, spec] of Object.entries(nodeSpecs)) {
    for (const other of words(spec[2])) {
      mustExist(other, 'links of ' + nodeId);
      if (!nodes[nodeId].links.includes(other)) nodes[nodeId].links.push(other);
      if (!nodes[other].links.includes(nodeId)) nodes[other].links.push(nodeId);
    }
  }
  const tokens: PromptToken[] = words(prompt).map((raw) => {
    const match = /^(.*?)\{([^}:]+)(?::([^}]+))?\}(.*)$/.exec(raw);
    if (!match) return { text: raw };
    const [, before, word, explicit, after] = match;
    const seed = explicit ?? word.toLowerCase();
    mustExist(seed, 'the prompt');
    return { text: before + word + after, seed };
  });
  const answer: Slot[] = slotSpecs.map(([best, needs, ok, bad1, bad2]) => {
    const needIds = words(needs);
    needIds.forEach((n) => mustExist(n, 'slot "' + best + '"'));
    return { best, needs: needIds, ok, bad: [bad1, bad2] };
  });
  return { id, tier, kind, prompt: tokens, nodes, answer };
}
