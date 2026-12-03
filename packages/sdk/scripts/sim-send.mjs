// Read-only: simulates hub.send() from a circuit owner to learn whether an *opened* container is required.
import { createPublicClient, http, parseAbi, defineChain } from 'viem';

const xl = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech'] } },
});
const pub = createPublicClient({ chain: xl, transport: http() });
const HUB = '0xe61A9C7213a6Aa616C246a2B569e555B417b25ee';
const P = '0x69f663931209096037474d7c20402232e5c762ca';
const hubAbi = parseAbi([
  'function send(address circuits, uint256 tokenId, bytes32 to, bytes32 ref, bytes payload) returns (uint256)',
]);
const erc721 = parseAbi(['function ownerOf(uint256) view returns (address)']);

for (const id of [1n, 2n, 1400n, 1420n]) {
  let owner;
  try {
    owner = await pub.readContract({
      address: P,
      abi: erc721,
      functionName: 'ownerOf',
      args: [id],
    });
  } catch (e) {
    console.log(`#${id} ownerOf ERR`, e.shortMessage);
    continue;
  }
  const code = await pub.getCode({ address: owner });
  const to = '0x' + '00'.repeat(31) + '01';
  try {
    const r = await pub.simulateContract({
      address: HUB,
      abi: hubAbi,
      functionName: 'send',
      args: [P, id, to, '0x' + '00'.repeat(32), '0x01'],
      account: owner,
    });
    console.log(
      `#${id} owner=${owner.slice(0, 10)} (contract:${!!code}) send SIM OK -> index`,
      r.result,
    );
  } catch (e) {
    console.log(
      `#${id} owner=${owner.slice(0, 10)} (contract:${!!code}) send SIM REVERT:`,
      (e.shortMessage ?? '').split('\n')[0],
      e.cause?.data ?? '',
    );
  }
}
