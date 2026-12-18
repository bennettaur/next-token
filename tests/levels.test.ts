import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/content/levels';
import { BASE_CONTEXT, newSave, roundConfig, SESSION_LENGTH, UPGRADES } from '../src/game/progress';
import type { Level, NodeId } from '../src/game/types';

const neededNodes = (level: Level) => new Set(level.answer.flatMap((slot) => slot.needs));

/** Context slots a careful player needs for a perfect answer: always walk to the nearest missing concept. */
function contextForPerfect(level: Level): number {
  const needed = neededNodes(level);
  const active = new Set<NodeId>();
  const seeds = level.prompt.flatMap((t) => (t.seed ? [t.seed] : []));
  for (const seed of seeds) if (needed.has(seed)) active.add(seed);
  if (active.size === 0) active.add(seeds.find((s) => level.nodes[s].rel > 0)!);
  for (;;) {
    const missing = [...needed].filter((n) => !active.has(n));
    if (missing.length === 0) return active.size;
    // Breadth-first search out from everything active. Unloaded seeds are free starting points too.
    const from = new Map<NodeId, NodeId | null>();
    const queue: NodeId[] = [];
    for (const id of [...active, ...seeds]) {
      if (!from.has(id)) {
        from.set(id, null);
        queue.push(id);
      }
    }
    let found: NodeId | undefined;
    while (queue.length > 0 && !found) {
      const id = queue.shift()!;
      if (needed.has(id) && !active.has(id)) found = id;
      for (const link of level.nodes[id].links) {
        if (!from.has(link)) {
          from.set(link, id);
          queue.push(link);
        }
      }
    }
    if (!found) throw new Error(level.id + ': cannot reach ' + missing.join(', '));
    for (let at: NodeId | null = found; at; at = from.get(at) ?? null) active.add(at);
  }
}

describe('level content', () => {
  it('has unique ids', () => {
    const ids = LEVELS.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has enough tier 1 prompts for a first session', () => {
    expect(LEVELS.filter((l) => l.tier === 1).length).toBeGreaterThanOrEqual(SESSION_LENGTH);
  });

  const maxed = newSave();
  maxed.upgrades.ram = UPGRADES.find((u) => u.id === 'ram')!.costs.length;
  const maxContext = roundConfig(maxed, LEVELS[0]).capacity;

  for (const level of LEVELS) {
    describe(level.id, () => {
      it('has a seed word that is on topic', () => {
        const seeds = level.prompt.filter((t) => t.seed);
        expect(seeds.some((t) => level.nodes[t.seed!].rel > 0)).toBe(true);
      });

      it('marks exactly the on-topic concepts the answer uses as needed', () => {
        const needed = neededNodes(level);
        for (const id of needed) expect(level.nodes[id].rel, id).toBeGreaterThan(0);
        for (const node of Object.values(level.nodes)) {
          if (node.rel === 2) expect(needed.has(node.id), node.id + ' is unused').toBe(true);
        }
      });

      it('gives every answer step four distinct tokens', () => {
        for (const slot of level.answer) {
          const texts = [slot.best, slot.ok, ...slot.bad];
          expect(new Set(texts).size, slot.best).toBe(4);
        }
      });

      it('allows a perfect answer within the context a player can have', () => {
        const cost = contextForPerfect(level);
        expect(cost).toBeLessThanOrEqual(maxContext);
        if (level.tier === 1) expect(cost).toBeLessThanOrEqual(BASE_CONTEXT);
      });
    });
  }
});
