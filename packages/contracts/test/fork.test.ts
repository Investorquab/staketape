/**
 * Runs Staketape against the REAL TapeOut factory and processor on an X Layer mainnet fork.
 * Spends nothing. Enable with FORK=1 (needs network access to the X Layer RPC).
 */
import { expect } from 'chai';
import hre from 'hardhat';
import { time, reset } from '@nomicfoundation/hardhat-network-helpers';
import { encodeAbiParameters, keccak256, parseAbi, encodeFunctionData, type Hex } from 'viem';

const FACTORY = '0x1f09DAeFA827f02CBb40967cc91b259763760761';
const TAPELIQUID = '0x69f663931209096037474d7c20402232e5c762ca'; // processor #265
const NAND_CIRCUIT = 1n; // circuit #1 on #265: a single NAND, nIn = 2, nOut = 1
const RPC = process.env.XLAYER_RPC ?? 'https://rpc.xlayer.tech';

(process.env.FORK ? describe : describe.skip)(
  'Staketape on an X Layer fork (real TapeOut)',
  function () {
    this.timeout(180_000);

    before(async () => {
      await reset(RPC);
    });

    for (const [value, expected, label] of [
      [0n, 3, 'NAND(0,0) = 1 → HIT'],
      [3n, 4, 'NAND(1,1) = 0 → MISS'],
    ] as const) {
      it(label, async () => {
        const [alice] = await hre.viem.getWalletClients();
        const pub = await hre.viem.getPublicClient();
        const metric = await hre.viem.deployContract('MockMetric');
        const st = await hre.viem.deployContract('Staketape', [FACTORY, 86400n]);
        const now = BigInt(await time.latest());
        const claim = {
          target: metric.address,
          data: encodeFunctionData({
            abi: parseAbi(['function read() view returns (uint256)']),
            functionName: 'read',
          }),
          processor: TAPELIQUID as Hex,
          circuitId: NAND_CIRCUIT,
          at: now + 600n,
        };
        const salt = keccak256('0x1234');
        const h = keccak256(
          encodeAbiParameters(
            [
              { type: 'uint256' },
              { type: 'address' },
              { type: 'address' },
              { type: 'address' },
              { type: 'bytes32' },
              { type: 'address' },
              { type: 'uint256' },
              { type: 'uint64' },
              { type: 'bytes32' },
            ],
            [
              BigInt(await pub.getChainId()),
              st.address,
              alice!.account.address,
              claim.target,
              keccak256(claim.data),
              claim.processor,
              claim.circuitId,
              claim.at,
              salt,
            ],
          ),
        );
        await st.write.commit([h, now + 60n], { value: 10n ** 14n });
        await time.increaseTo(now + 60n);
        await st.write.reveal([0n, claim, salt]); // real factory.isCPU + real circuitInfo
        await metric.write.set([value]);
        await time.increaseTo(claim.at);
        const tx = await st.write.resolve([0n]); // real processor.eval
        const rcpt = await pub.waitForTransactionReceipt({ hash: tx });
        console.log(`      resolve gas: ${rcpt.gasUsed}`);
        expect((await st.read.getCall([0n])).state).to.equal(expected);
      });
    }
  },
);
