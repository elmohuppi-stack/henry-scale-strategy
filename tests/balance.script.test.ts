// `npm run balance`: prints the balance table for all three difficulties (SM6 phase 12). Not part of `npm test`.
import { it } from 'vitest';
import { balanceRow, balanceTable, DIFFICULTIES } from './balance';

it('prints the balance table', () => {
  const rows = DIFFICULTIES.map((d) => balanceRow(d));
  console.log('\n' + balanceTable(rows));
}, 0);
