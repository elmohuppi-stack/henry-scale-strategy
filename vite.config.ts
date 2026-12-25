import { defineConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
/** The app version, from package.json (Main menu plan §3): shown on the menu and written into save files */
const version: string = JSON.parse(readFileSync(root + 'package.json', 'utf8')).version;
/** The sound credits: public/audio/CREDITS.md as text at build time (Vite does not import from public/) */
const CREDITS_ID = 'virtual:credits-md';

/** `npm test` runs only the quick tests. Whole voyages and balance runs take minutes to hours and have their own commands. */
const SUITES: Record<string, { include: string[]; testTimeout: number }> = {
  long: { include: ['tests/long/*.test.ts'], testTimeout: 1_800_000 },
  balance: { include: ['tests/balance/*.test.ts'], testTimeout: 3_600_000 },
};
const QUICK = { include: ['tests/*.test.ts'], testTimeout: 30_000 };

export default defineConfig(({ mode }) => ({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [{
    name: 'credits-md',
    resolveId(id) { return id === CREDITS_ID ? '\0' + CREDITS_ID : null; },
    load(id) {
      if (id !== '\0' + CREDITS_ID) return null;
      return `export default ${JSON.stringify(readFileSync(root + 'public/audio/CREDITS.md', 'utf8'))};`;
    },
  }],
  test: { ...(SUITES[mode] ?? QUICK), hookTimeout: 1_800_000 },
}));
