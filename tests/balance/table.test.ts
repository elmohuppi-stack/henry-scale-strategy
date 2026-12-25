// `npm run balance`: prints the balance table for all three difficulties (SM6 phase 12). Not part of `npm test`.
// The table is also written to the file named in BALANCE_OUT, because vitest hides console output of long runs.
import { it } from 'vitest';
import { balanceRow, balanceTable, DIFFICULTIES } from './balance';

it('prints the balance table', async () => {
  const env0 = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env;
  const only = env0?.BALANCE_ONLY?.split(",") as typeof DIFFICULTIES | undefined;
  const rows = DIFFICULTIES.filter((d) => !only || only.includes(d)).map((d) => balanceRow(d));
  const text = balanceTable(rows);
  console.log('\n' + text);
  const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env;
  const out = env?.BALANCE_OUT;
  if (out) {
    const modName = 'node:fs';
    const fs = (await import(/* @vite-ignore */ modName)) as { writeFileSync(p: string, s: string): void };
    fs.writeFileSync(out, text + '\n');
  }
}, 3_600_000);
