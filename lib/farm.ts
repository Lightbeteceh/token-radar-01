// Farm module: costed verdicts and steps on the standard $1,000 slice.
// Interface is farmEconomics(protocol, expectedValue) and farmSteps(...);
// the gas table and action wording are implementation.

import type { SnapshotProtocol } from './snapshot.ts';

export const FARM = {
  slice_usd: 1000,
  hold_days: 90,
  haircut: 0.5,
  carry_rate: 0.04,
  transactions: 14,
  hours: 3.5,
};

const GAS_USD: Record<string, number> = {
  Ethereum: 18, Bitcoin: 12, Solana: 0.05, Base: 0.4, Arbitrum: 0.5,
  Optimism: 0.4, Polygon: 0.3, 'BNB Smart Chain': 0.5, Avalanche: 0.6,
  Tron: 1.5, Sui: 0.1, Aptos: 0.1, Near: 0.1, Starknet: 0.5, zkSync: 0.5,
  Linea: 0.5, Scroll: 0.5, Blast: 0.5, Mantle: 0.4, Sei: 0.2, Injective: 0.2,
};

export interface FarmEconomics {
  chain: string;
  gas_per_tx: number;
  gas_total: number;
  carry: number;
  gross: number;
  net: number;
  net_per_hour: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
}

export function farmEconomics(p: SnapshotProtocol, expectedValue: number): FarmEconomics {
  const chains = p.chains.length > 0 ? p.chains : ['Ethereum'];
  const chain = [...chains].sort((a, b) => (GAS_USD[a] ?? 3) - (GAS_USD[b] ?? 3))[0]!;
  const gasPerTx = GAS_USD[chain] ?? 3;
  const gasTotal = gasPerTx * FARM.transactions;
  const carry = FARM.slice_usd * FARM.carry_rate * (FARM.hold_days / 365);
  const gross = expectedValue * (FARM.slice_usd / Math.max(1, p.tvl_usd)) * FARM.haircut;
  const net = gross - gasTotal - carry;
  const netPerHour = net / FARM.hours;
  const verdict = net > 50 && netPerHour > 15 ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
  return { chain, gas_per_tx: gasPerTx, gas_total: gasTotal, carry, gross, net, net_per_hour: netPerHour, verdict };
}

function actionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const cap = `$${FARM.slice_usd.toLocaleString('en-US')}`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply ${cap} of USDC to ${p.name} on ${chain}, borrow a small amount against it and keep loan-to-value under 50% so it never liquidates.`;
  if (c.includes('dex') || c.includes('leveraged farm'))
    return `Provide ${cap} of liquidity to ${p.name}'s deepest pool on ${chain} in a range you can rebalance weekly, and keep the position open.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options'))
    return `Deposit ${cap} of USDC as margin on ${p.name} (${chain}) and run one small hedged position, rebalanced weekly, not a leveraged bet.`;
  if (c.includes('prediction'))
    return `Fund ${cap} on ${p.name} (${chain}) and place one position per week in liquid markets, letting each settle instead of trading in and out.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk'))
    return `Deposit ${cap} into a ${p.name} vault on ${chain} and keep the vault shares in the same wallet for the whole hold.`;
  if (c.includes('rwa'))
    return `Mint ${cap} of ${p.name}'s yield-bearing asset on ${chain} and hold it so the yield accrues to your wallet.`;
  if (c.includes('basis'))
    return `Deposit ${cap} of USDC into ${p.name}'s basis vault on ${chain} and keep the position through several funding cycles.`;
  if (c.includes('payment'))
    return `Route real payments totalling ${cap} through ${p.name} on ${chain} across the hold, instead of one test transfer.`;
  if (c.includes('yield'))
    return `Deposit ${cap} into ${p.name}'s highest-TVL yield strategy on ${chain} and let it compound in place.`;
  if (c.includes('stable'))
    return `Mint or deposit ${cap} of the stable asset through ${p.name} on ${chain} and hold through at least one rebasing cycle.`;
  if (c.includes('insurance'))
    return `Buy ${cap} of cover from ${p.name} on ${chain} and keep the policy active for the whole hold.`;
  return `Deposit ${cap} of USDC into ${p.name} on ${chain} and keep the position open for the whole hold.`;
}

const money = (x: number) =>
  x >= 100 ? `$${Math.round(x).toLocaleString('en-US')}` : `$${x.toFixed(2)}`;

export function farmSteps(p: SnapshotProtocol, econ: FarmEconomics, expectedValue: number, asOf: string): string[] {
  const steps = [
    `Verdict ${econ.verdict}: a $1,000 slice held ${FARM.hold_days} days has pro-rata gross ${money(econ.gross)} (expected value ${money(expectedValue)} x $1,000 / TVL x 50% haircut), net ${money(econ.net)} after gas and carry, ${money(econ.net_per_hour)} per hands-on hour. Cost: nothing to read. Time: 2 minutes.`,
    `Use a fresh wallet funded on ${econ.chain}, the cheapest chain ${p.name} runs on in this snapshot, and keep its seed phrase offline. Cost: about ${money(econ.gas_per_tx)} of gas to fund. Time: 5 minutes.`,
    `${actionFor(p, econ.chain)} Cost: $1,000 of capital and about ${money(econ.gas_per_tx * 2)} of gas. Time: 20 minutes to set up.`,
    `Make one qualifying action each week for ${Math.round(FARM.hold_days / 7)} weeks — a deposit, borrow, swap or vote — spread across different days, not one burst. Cost: about ${money(econ.gas_per_tx)} of gas a week, ${money(econ.gas_total)} across all ${FARM.transactions} transactions. Time: 10 minutes a week.`,
    `Hold the full ${FARM.hold_days} days so the activity spans more than one snapshot; withdrawing early usually voids the farm. Cost: 4%/yr carry on $1,000 is ${money(econ.carry)} for the hold. Time: ${FARM.hold_days} days.`,
    `Every two weeks, open ${p.name}'s own points or rewards page from its official site and confirm the position still counts; this radar's snapshot is dated ${asOf}. Cost: no fee to check, and never pay to claim. Time: 10 minutes every two weeks.`,
    `Exit rule: if TVL falls more than 30% in a week or the protocol announces a token with no user allocation, unwind within a day instead of holding for hope. Cost: about ${money(econ.gas_per_tx)} of gas. Time: 10 minutes.`,
    `Eligibility hygiene: one wallet, one identity, no self-referrals and no wash volume; keep the $1,000 slice as real exposure the whole hold, because retroactive filters usually drop circular or same-day activity. Cost: none beyond the gas already counted. Time: 5 minutes to set up a simple log.`,
    `Sizing check: this verdict flips if expected value halves, so re-run the numbers before adding capital beyond the $1,000 slice; scale only if net per hour stays above $15 after the extra gas. Cost: nothing to check. Time: 5 minutes.`,
    `Claim only from the link the protocol itself publishes, ignore any airdrop link sent in a message, and log wallet, dates and transactions so the position can be repeated or unwound cleanly. Cost: gas only, about ${money(econ.gas_per_tx)}. Time: 10 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

