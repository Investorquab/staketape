import { decodeEventLog, type Address, type Hex, type WalletClient } from 'viem';
import { DEPLOYMENT, staketapeAbi, xlayer, type Claim } from '@staketape/sdk';
import { fees, pub } from './wallet';

const st = { address: DEPLOYMENT.staketape, abi: staketapeAbi } as const;

async function send(wallet: WalletClient, req: Record<string, unknown>) {
  const hash = await wallet.writeContract({
    ...st,
    chain: xlayer,
    account: wallet.account!,
    ...(await fees()),
    ...req,
  } as unknown as Parameters<WalletClient['writeContract']>[0]);
  const rc = await pub.waitForTransactionReceipt({ hash });
  if (rc.status !== 'success') throw new Error(`Transaction failed: ${hash}`);
  return rc;
}

export async function commitCall(wallet: WalletClient, hash: Hex, openTime: bigint, stake: bigint) {
  const rc = await send(wallet, { functionName: 'commit', args: [hash, openTime], value: stake });
  for (const l of rc.logs) {
    if (l.address.toLowerCase() !== DEPLOYMENT.staketape.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: staketapeAbi, data: l.data, topics: l.topics });
      if (ev.eventName === 'Committed') return { id: Number(ev.args.id), tx: rc.transactionHash };
    } catch {
      /* other event */
    }
  }
  throw new Error('Committed event not found');
}

export const revealCall = (w: WalletClient, id: number, c: Claim, salt: Hex) =>
  send(w, { functionName: 'reveal', args: [BigInt(id), c, salt] });
export const resolveCall = (w: WalletClient, id: number) =>
  send(w, { functionName: 'resolve', args: [BigInt(id)], gas: 1_500_000n });
export const forfeitCall = (w: WalletClient, id: number) =>
  send(w, { functionName: 'forfeit', args: [BigInt(id)] });
export const withdraw = (w: WalletClient) => send(w, { functionName: 'withdraw', args: [] });

export const withdrawable = (a: Address) =>
  pub.readContract({ ...st, functionName: 'withdrawable', args: [a] });

/** Human message for a wallet or contract error. */
export function errorText(e: unknown): string {
  const m = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message;
  if (/user rejected|denied/i.test(m)) return 'You cancelled the request in your wallet.';
  if (/insufficient funds/i.test(m)) return 'Not enough OKB on X Layer for this transaction.';
  return m.split('\n')[0] ?? 'Something failed.';
}
