// Public labels for the Staketape team's own demo wallets and calls, so nobody mistakes a
// demo for a user. Anyone else who seals a call appears on the board with no label.
import { DEPLOYMENT } from '@staketape/sdk';

export const KNOWN_CALLERS: Record<string, string> = {
  '0xef13e991a967dd0cbf79d0b60ab71cd09401442b': 'Staketape team, demo',
  '0x08a88658ccdd423f183e255b29c7a9d1dc838047': 'Demo caller B',
};

export const knownCaller = (a: string) => KNOWN_CALLERS[a.toLowerCase()];

/** What each demo call on this deployment was made to show. */
const NOTES: Record<string, Record<number, string>> = {
  '0x051fb2fea9384994f66e9a36778f9a7da64fc996': {
    0: 'Demo, a real prediction: TapeOut grew about 4 processors a day this week.',
    1: 'Demo, a real prediction in the other direction (at most).',
    2: 'Demo: expected to hold, to show a stake coming back.',
    3: 'Demo: wrong on purpose, to show a stake burning.',
    4: 'Demo: never revealed on purpose, to show a forfeit. The stake was burned on 5 Dec.',
    5: 'Demo, a real prediction: processors went from 479 when sealed to 481.',
    6: 'Demo: expected to hold.',
    7: 'Demo: expected to hold.',
  },
};

export const demoNote = (id: number) => NOTES[DEPLOYMENT.staketape.toLowerCase()]?.[id];
