import { defineChain, type Address, type Chain } from 'viem';
import deployment from './deployment.json' with { type: 'json' };

export const xlayer: Chain = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech'] } },
  blockExplorers: { default: { name: 'OKLink', url: 'https://www.oklink.com/xlayer' } },
  contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } },
});

/** The live Staketape deployment on X Layer mainnet. */
export const DEPLOYMENT = {
  chainId: deployment.chainId,
  staketape: deployment.staketape as Address,
  processor: deployment.processor as Address,
  circuitId: BigInt(deployment.circuitId),
  width: deployment.width,
  grace: BigInt(deployment.grace),
  /** Seconds after the measurement time in which a hit can still be recorded; 0 = no limit (v1). */
  judgeWindow: BigInt((deployment as { judgeWindow?: string }).judgeWindow ?? 0),
  netlistHash: deployment.netlistHash as `0x${string}`,
  factory: deployment.factory as Address,
  deployBlock: BigInt(deployment.deployBlock),
  deployTx: deployment.deployTx as `0x${string}`,
  tapeoutTx: deployment.tapeoutTx as `0x${string}`,
};

export const ADDRESSES = {
  multicall3: '0xcA11bde05977b3631167028862bE2a173976CA11' as Address,
  tapeoutFactory: '0x1f09DAeFA827f02CBb40967cc91b259763760761' as Address,
  USDT: '0x1E4a5963aBFD975d8c9021ce480b42188849D41d' as Address,
  USDC: '0x74b7F16337b8972027F6196A17a631aC6dE26d22' as Address,
  WOKB: '0xe538905cf8410324e03A5A23C1c177a474D59b2b' as Address,
  WETH: '0x5A77f1443D16ee5761d310e38b62f77f726bC71c' as Address,
};

export const explorerTx = (h: string) => `https://www.oklink.com/xlayer/tx/${h}`;
export const explorerAddress = (a: string) => `https://www.oklink.com/xlayer/address/${a}`;
