// Regenerates src/abi.ts from the compiled Staketape artifact.
import { readFileSync, writeFileSync } from 'node:fs';
const a = JSON.parse(
  readFileSync(
    new URL('../../contracts/artifacts/contracts/Staketape.sol/Staketape.json', import.meta.url),
    'utf8',
  ),
);
writeFileSync(
  new URL('../src/abi.ts', import.meta.url),
  `// Generated from packages/contracts artifacts by scripts/gen-abi.mjs. Do not edit.\nexport const staketapeAbi = ${JSON.stringify(a.abi, null, 2)} as const;\n`,
);
