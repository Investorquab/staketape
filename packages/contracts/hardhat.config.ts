import type { HardhatUserConfig } from 'hardhat/config';
import '@nomicfoundation/hardhat-viem';
import '@nomicfoundation/hardhat-network-helpers';

// Deploy keys are never read from this repo: scripts load them from a file path given in
// STAKETAPE_KEY_FILE, kept outside version control.
const config: HardhatUserConfig = {
  solidity: {
    version: '0.8.28',
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris' },
  },
  networks: {
    xlayer: { url: process.env.XLAYER_RPC ?? 'https://rpc.xlayer.tech', chainId: 196 },
  },
};

export default config;
