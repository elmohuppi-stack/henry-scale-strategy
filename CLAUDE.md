# Working on this project

## Tests: run as little as the change needs
Whole-game simulations cost minutes to hours. Do not run them to check ordinary work.

| Change | Run |
|---|---|
| Any small change (layout, pipes, UI, text, one module) | Only the related files: `npx vitest run tests/<file>.test.ts` |
| Before a commit or merge | `npm test` once (quick tests, under a minute) and `npm run build` |
| Oxygen, power, crew or event rules in `src/sim` | The two above. Then suggest `npm run test:long` to the user and let them decide |
| Balance | `npm run balance` or `npm run balance:test`, only when the user asks for it |

- Never start `test:long` or a balance run without the user's yes in this conversation.
- Do not write temporary tests or scripts that play the game over several days or seeds. To check a mechanic, build a small ship and step it for seconds.
- Do not run a suite again when nothing it covers has changed since it last passed.
- Text, docs and styling need no tests. `npm run build` is enough for code that only affects drawing.

## Where tests go
- `tests/*.test.ts`: quick tests, the only ones `npm test` and `npx vitest run` find. Keep each under a few seconds: a game day is 720 sim seconds, or about 5 s of real time on the example ship.
- `tests/long/`: runs of several game days. Add checks to the existing 30-day run instead of starting another.
- `tests/balance/`: many seeds per difficulty.
- Use `createDefaultShip` from `tests/helpers/exampleShip`, which copies the ship instead of building it again.
