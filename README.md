# NEXT TOKEN

A browser game where you play the language model. A user sends a prompt, and you
have to read it, think, and write the answer one token at a time before the clock
runs out.

It runs entirely in the browser. There is no backend, and progress is saved in
`localStorage`.

## How a request plays

1. **Load context.** Pick the prompt words that matter. Each word takes a context
   slot. Filler words waste a slot, and some prompts contain bait.
2. **Think.** Four associations drop into four lanes. Pick the one that helps
   answer the prompt. Each pick takes a context slot and opens new associations.
   On-topic picks build a chain. Off-topic picks break it.
3. **Generate.** Write the answer one token at a time. The best token for a step
   only shows up if the concept behind it is in your context. Otherwise the lane
   is locked and you are left with a vague token or a wrong one.

Speed, chain length and answer quality set the score. A wrong token (a
hallucination) caps the grade at B, because a wrong fact costs more trust than a
vague one.

## Controls

| Key | Action |
| --- | --- |
| `D` `F` `J` `K` or `←` `↓` `↑` `→` | Pick a lane |
| `←` `→`, `Space`, `1`-`9` | Move and toggle prompt words while loading |
| `Enter` | Start a session, start thinking, or continue |
| `Space` | Stop thinking and answer now (think phase) |
| `1`-`6` | Buy an upgrade (in the lab) |
| `Q` | Call `search()` (needs the Tool calls upgrade) |
| `M` | Mute |
| `Esc` | Quit to the lab |

Everything is clickable too.

## Progression

Answers earn credits and XP. XP raises your model version, which unlocks harder
prompt tiers (five in total). Credits buy upgrades:

| Upgrade | In the game | In a real model |
| --- | --- | --- |
| RAM | More context slots | Context window size |
| GPU | More time per request | Tokens per second |
| Expert heads | A chance that a good option is highlighted | Attention heads that spot what matters |
| Tool calls | `search()` pulls in a missing concept for free | Tool use |
| Top-k sampler | One fewer wrong token per step | Sampling that cuts unlikely tokens |
| Fine-tuning | More credits per answer | Extra training on good examples |

## Where the game bends the truth

A real model does not pick words from four lanes. It scores every token it knows
and samples one, and its "associations" are patterns of numbers, not a tidy graph
of labelled concepts. The game keeps the parts that carry over: text becomes
tokens, context is limited, thinking first makes better answers, output comes one
token at a time, and missing information leads to vague or made-up answers.

The numbers under each prompt word are decoration. Real token ids come from a
tokenizer's vocabulary, and one word is often several tokens.

## Development

```sh
bun install
bun run dev        # dev server
bun run test       # unit tests
bun run build      # typecheck, then build static files into dist/
```

Every push to `main` runs the tests and deploys `dist/` to GitHub Pages at
<https://bennettaur.github.io/next-token/>. The repo's Pages source has to be set
to "GitHub Actions" (Settings → Pages).

Code layout:

- `src/game/` holds the rules: one request (`round.ts`) and saves, upgrades and
  session picking (`progress.ts`). It has no DOM code, so it is unit tested.
- `src/content/levels.ts` holds the prompts, grouped by tier. Each one has a
  small concept graph and an answer made of steps, built by `level()` in
  `src/content/build.ts`. `tests/levels.test.ts` checks that every prompt
  can be answered perfectly.
- `src/ui/` holds the screens, the background canvas and the synthesised sound.

### Adding a prompt

Add a `level(...)` call to the array for its tier in `src/content/levels.ts`:

- In the prompt text, `{word}` marks a word that activates the concept with the
  same lowercase id. `{word:id}` names the concept explicitly.
- Each concept is `[label, relevance, links]`. Relevance is 2 when the answer
  needs it, 1 when it is on topic, and 0 when it is a distraction.
- Each answer step is `[best token, concepts it needs, vague token, wrong token,
  wrong token]`.
