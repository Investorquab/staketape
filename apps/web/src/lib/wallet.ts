import {
  createPublicClient,
  createWalletClient,
  custom,
  fallback,
  http,
  type Address,
  type EIP1193Provider,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { xlayer } from '@staketape/sdk';

export const pub: PublicClient = createPublicClient({
  chain: xlayer,
  transport: fallback([http('https://rpc.xlayer.tech'), http('https://xlayerrpc.okx.com')]),
  batch: { multicall: true },
});

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
    okxwallet?: EIP1193Provider;
  }
}

/** Prefer the OKX Wallet extension, else any injected wallet. */
export function injected(): EIP1193Provider | null {
  return window.okxwallet ?? window.ethereum ?? null;
}

const XLAYER_PARAMS = {
  chainId: '0xc4',
  chainName: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: ['https://rpc.xlayer.tech'],
  blockExplorerUrls: ['https://www.oklink.com/xlayer'],
};

export async function connect(): Promise<{ wallet: WalletClient; address: Address }> {
  const p = injected();
  if (!p) throw new Error('No wallet found. Install OKX Wallet or another browser wallet.');
  const [address] = (await p.request({ method: 'eth_requestAccounts' })) as Address[];
  if (!address) throw new Error('The wallet returned no account.');
  const chainId = (await p.request({ method: 'eth_chainId' })) as string;
  if (parseInt(chainId, 16) !== 196) {
    try {
      await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0xc4' }] });
    } catch {
      await p.request({ method: 'wallet_addEthereumChain', params: [XLAYER_PARAMS] });
    }
  }
  const wallet = createWalletClient({ chain: xlayer, transport: custom(p), account: address });
  return { wallet, address };
}

/** Low fee caps matching X Layer's ~0.02 gwei gas price, so wallets don't overestimate. */
export async function fees() {
  const gp = await pub.getGasPrice();
  return { maxFeePerGas: gp * 3n, maxPriorityFeePerGas: gp / 10n + 1n };
}
