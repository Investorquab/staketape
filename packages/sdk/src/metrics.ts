import {
  decodeFunctionData,
  encodeFunctionData,
  getAddress,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import { ADDRESSES, DEPLOYMENT } from './chain.js';

/**
 * Metric presets: on-chain numbers anyone can read on X Layer with one `uint256` view call.
 * A preset is just a (target, calldata) pair; the contract accepts any such pair, and the UI
 * labels a call "known metric" only when it matches a preset here.
 */
export interface Metric {
  id: string;
  label: string;
  /** Human description of the measured number. */
  describe: string;
  target: Address;
  data: Hex;
  decimals: number;
  unit: string;
}

const erc20 = parseAbi([
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
]);
const multicall = parseAbi(['function getEthBalance(address) view returns (uint256)']);
const factory = parseAbi(['function cpuCount() view returns (uint256)']);
const processor = parseAbi(['function nextId() view returns (uint256)']);
const staketape = parseAbi(['function callCount() view returns (uint256)']);

const TOKENS = [
  { sym: 'USDT', address: ADDRESSES.USDT, decimals: 6 },
  { sym: 'USDC', address: ADDRESSES.USDC, decimals: 6 },
  { sym: 'WOKB', address: ADDRESSES.WOKB, decimals: 18 },
  { sym: 'WETH', address: ADDRESSES.WETH, decimals: 18 },
] as const;

/** Fixed presets (no parameters). */
export const PRESETS: Metric[] = [
  {
    id: 'tapeout-processors',
    label: 'TapeOut processors on X Layer',
    describe: 'number of processors registered with the TapeOut factory',
    target: ADDRESSES.tapeoutFactory,
    data: encodeFunctionData({ abi: factory, functionName: 'cpuCount' }),
    decimals: 0,
    unit: 'processors',
  },
  {
    id: 'staketape-calls',
    label: 'Calls made on Staketape',
    describe: 'number of calls ever committed to Staketape',
    target: DEPLOYMENT.staketape,
    data: encodeFunctionData({ abi: staketape, functionName: 'callCount' }),
    decimals: 0,
    unit: 'calls',
  },
  ...TOKENS.map((t) => ({
    id: `supply-${t.sym.toLowerCase()}`,
    label: `${t.sym} supply on X Layer`,
    describe: `total supply of ${t.sym} on X Layer`,
    target: t.address,
    data: encodeFunctionData({ abi: erc20, functionName: 'totalSupply' }),
    decimals: t.decimals,
    unit: t.sym,
  })),
];

/** Parameterised presets. */
export const metricBuilders = {
  okbBalance(who: Address): Metric {
    const a = getAddress(who);
    return {
      id: `okb-balance:${a}`,
      label: `OKB balance of ${short(a)}`,
      describe: `native OKB held by ${a}`,
      target: ADDRESSES.multicall3,
      data: encodeFunctionData({ abi: multicall, functionName: 'getEthBalance', args: [a] }),
      decimals: 18,
      unit: 'OKB',
    };
  },
  tokenBalance(sym: (typeof TOKENS)[number]['sym'], who: Address): Metric {
    const t = TOKENS.find((x) => x.sym === sym)!;
    const a = getAddress(who);
    return {
      id: `balance-${sym.toLowerCase()}:${a}`,
      label: `${sym} balance of ${short(a)}`,
      describe: `${sym} held by ${a}`,
      target: t.address,
      data: encodeFunctionData({ abi: erc20, functionName: 'balanceOf', args: [a] }),
      decimals: t.decimals,
      unit: sym,
    };
  },
  circuitsOn(proc: Address, name: string): Metric {
    return {
      id: `circuits:${getAddress(proc)}`,
      label: `Circuits taped out on ${name}`,
      describe: `next circuit id on TapeOut processor ${proc} (circuits so far + 1)`,
      target: getAddress(proc),
      data: encodeFunctionData({ abi: processor, functionName: 'nextId' }),
      decimals: 0,
      unit: 'circuits',
    };
  },
};

export const TOKEN_SYMBOLS = TOKENS.map((t) => t.sym);

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * Recognise a revealed (target, data) pair. Returns the matching metric, or null for a
 * custom target, which the UI must flag: a custom contract can return any number.
 */
export function identifyMetric(target: Address, data: Hex): Metric | null {
  const t = getAddress(target);
  const d = data.toLowerCase();
  for (const p of PRESETS) if (getAddress(p.target) === t && p.data.toLowerCase() === d) return p;
  try {
    if (t === getAddress(ADDRESSES.multicall3)) {
      const f = decodeFunctionData({ abi: multicall, data });
      if (f.functionName === 'getEthBalance') return metricBuilders.okbBalance(f.args[0]);
    }
    const tok = TOKENS.find((x) => getAddress(x.address) === t);
    if (tok) {
      const f = decodeFunctionData({ abi: erc20, data });
      if (f.functionName === 'balanceOf') return metricBuilders.tokenBalance(tok.sym, f.args[0]);
    }
  } catch {
    /* not a preset shape */
  }
  return null;
}

/** Format a raw integer with `decimals` (no float rounding). */
export function formatUnits(raw: bigint, decimals: number, maxFrac = 6): string {
  if (decimals === 0) return raw.toLocaleString('en-US');
  const s = raw.toString().padStart(decimals + 1, '0');
  const int = BigInt(s.slice(0, -decimals)).toLocaleString('en-US');
  const frac = s.slice(-decimals).slice(0, maxFrac).replace(/0+$/, '');
  return frac ? `${int}.${frac}` : int;
}

/** Parse a human decimal string into raw units. */
export function parseUnits(text: string, decimals: number): bigint {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) throw new Error('enter a plain number');
  const [i, f = ''] = t.split('.');
  if (f.length > decimals) throw new Error(`at most ${decimals} decimals`);
  return BigInt(i! + f.padEnd(decimals, '0'));
}
