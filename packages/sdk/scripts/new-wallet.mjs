import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { writeFileSync, existsSync } from 'node:fs';
const path = process.argv[2];
if (!path) {
  console.error('usage: new-wallet.mjs <keyfile>');
  process.exit(1);
}
if (existsSync(path)) {
  const a = JSON.parse((await import('node:fs')).readFileSync(path, 'utf8'));
  console.log('EXISTS ' + a.address);
  process.exit(0);
}
const pk = generatePrivateKey();
const acct = privateKeyToAccount(pk);
writeFileSync(path, JSON.stringify({ address: acct.address, privateKey: pk }, null, 2) + '\n', {
  mode: 0o600,
});
console.log('ADDRESS=' + acct.address);
