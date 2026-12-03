// Generated from packages/contracts artifacts by scripts/gen-abi.mjs. Do not edit.
export const staketapeAbi = [
  {
    inputs: [
      {
        internalType: 'contract ITapeOutFactory',
        name: 'factory_',
        type: 'address',
      },
      {
        internalType: 'uint64',
        name: 'grace_',
        type: 'uint64',
      },
      {
        internalType: 'uint64',
        name: 'judgeWindow_',
        type: 'uint64',
      },
      {
        internalType: 'contract ITapeOutProcessor',
        name: 'processor_',
        type: 'address',
      },
      {
        internalType: 'uint256',
        name: 'circuitId_',
        type: 'uint256',
      },
      {
        internalType: 'bytes32',
        name: 'netlistHash_',
        type: 'bytes32',
      },
    ],
    stateMutability: 'nonpayable',
    type: 'constructor',
  },
  {
    inputs: [],
    name: 'BadCircuit',
    type: 'error',
  },
  {
    inputs: [],
    name: 'BadMeasurementTime',
    type: 'error',
  },
  {
    inputs: [],
    name: 'BadOpenTime',
    type: 'error',
  },
  {
    inputs: [],
    name: 'BadThreshold',
    type: 'error',
  },
  {
    inputs: [],
    name: 'HashMismatch',
    type: 'error',
  },
  {
    inputs: [],
    name: 'NotACPU',
    type: 'error',
  },
  {
    inputs: [],
    name: 'NotOpenYet',
    type: 'error',
  },
  {
    inputs: [],
    name: 'NothingToWithdraw',
    type: 'error',
  },
  {
    inputs: [],
    name: 'OutOfGas',
    type: 'error',
  },
  {
    inputs: [],
    name: 'RevealWindowClosed',
    type: 'error',
  },
  {
    inputs: [],
    name: 'RevealWindowOpen',
    type: 'error',
  },
  {
    inputs: [],
    name: 'StakeTooLarge',
    type: 'error',
  },
  {
    inputs: [],
    name: 'TooEarly',
    type: 'error',
  },
  {
    inputs: [],
    name: 'TransferFailed',
    type: 'error',
  },
  {
    inputs: [],
    name: 'UnknownCall',
    type: 'error',
  },
  {
    inputs: [
      {
        internalType: 'enum Staketape.State',
        name: 'state',
        type: 'uint8',
      },
    ],
    name: 'WrongState',
    type: 'error',
  },
  {
    anonymous: false,
    inputs: [
      {
        indexed: true,
        internalType: 'uint256',
        name: 'id',
        type: 'uint256',
      },
      {
        indexed: true,
        internalType: 'address',
        name: 'caller',
        type: 'address',
      },
      {
        indexed: false,
        internalType: 'bytes32',
        name: 'commitHash',
        type: 'bytes32',
      },
      {
        indexed: false,
        internalType: 'uint64',
        name: 'openTime',
        type: 'uint64',
      },
      {
        indexed: false,
        internalType: 'uint256',
        name: 'stake',
        type: 'uint256',
      },
    ],
    name: 'Committed',
    type: 'event',
  },
  {
    anonymous: false,
    inputs: [
      {
        indexed: true,
        internalType: 'uint256',
        name: 'id',
        type: 'uint256',
      },
    ],
    name: 'Forfeited',
    type: 'event',
  },
  {
    anonymous: false,
    inputs: [
      {
        indexed: true,
        internalType: 'uint256',
        name: 'id',
        type: 'uint256',
      },
      {
        indexed: false,
        internalType: 'enum Staketape.State',
        name: 'outcome',
        type: 'uint8',
      },
      {
        indexed: false,
        internalType: 'uint256',
        name: 'measured',
        type: 'uint256',
      },
      {
        indexed: false,
        internalType: 'uint64',
        name: 'measuredAt',
        type: 'uint64',
      },
    ],
    name: 'Resolved',
    type: 'event',
  },
  {
    anonymous: false,
    inputs: [
      {
        indexed: true,
        internalType: 'uint256',
        name: 'id',
        type: 'uint256',
      },
      {
        indexed: true,
        internalType: 'address',
        name: 'target',
        type: 'address',
      },
      {
        indexed: false,
        internalType: 'bytes',
        name: 'data',
        type: 'bytes',
      },
      {
        indexed: false,
        internalType: 'uint8',
        name: 'shift',
        type: 'uint8',
      },
      {
        indexed: false,
        internalType: 'bool',
        name: 'atMost',
        type: 'bool',
      },
      {
        indexed: false,
        internalType: 'uint256',
        name: 'threshold',
        type: 'uint256',
      },
      {
        indexed: false,
        internalType: 'uint64',
        name: 'at',
        type: 'uint64',
      },
    ],
    name: 'Revealed',
    type: 'event',
  },
  {
    anonymous: false,
    inputs: [
      {
        indexed: true,
        internalType: 'address',
        name: 'to',
        type: 'address',
      },
      {
        indexed: false,
        internalType: 'uint256',
        name: 'amount',
        type: 'uint256',
      },
    ],
    name: 'Withdrawn',
    type: 'event',
  },
  {
    inputs: [],
    name: 'BURN',
    outputs: [
      {
        internalType: 'address',
        name: '',
        type: 'address',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'MAX_HORIZON',
    outputs: [
      {
        internalType: 'uint64',
        name: '',
        type: 'uint64',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'METRIC_GAS',
    outputs: [
      {
        internalType: 'uint256',
        name: '',
        type: 'uint256',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'callCount',
    outputs: [
      {
        internalType: 'uint256',
        name: '',
        type: 'uint256',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'circuitId',
    outputs: [
      {
        internalType: 'uint256',
        name: '',
        type: 'uint256',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      {
        internalType: 'bytes32',
        name: 'commitHash',
        type: 'bytes32',
      },
      {
        internalType: 'uint64',
        name: 'openTime',
        type: 'uint64',
      },
    ],
    name: 'commit',
    outputs: [
      {
        internalType: 'uint256',
        name: 'id',
        type: 'uint256',
      },
    ],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [],
    name: 'factory',
    outputs: [
      {
        internalType: 'contract ITapeOutFactory',
        name: '',
        type: 'address',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      {
        internalType: 'uint256',
        name: 'id',
        type: 'uint256',
      },
    ],
    name: 'forfeit',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [
      {
        internalType: 'uint256',
        name: 'id',
        type: 'uint256',
      },
    ],
    name: 'getCall',
    outputs: [
      {
        components: [
          {
            internalType: 'address',
            name: 'caller',
            type: 'address',
          },
          {
            internalType: 'uint96',
            name: 'stake',
            type: 'uint96',
          },
          {
            internalType: 'uint64',
            name: 'committedAt',
            type: 'uint64',
          },
          {
            internalType: 'uint64',
            name: 'openTime',
            type: 'uint64',
          },
          {
            internalType: 'enum Staketape.State',
            name: 'state',
            type: 'uint8',
          },
          {
            internalType: 'bytes32',
            name: 'commitHash',
            type: 'bytes32',
          },
        ],
        internalType: 'struct Staketape.Call',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      {
        internalType: 'uint256',
        name: 'id',
        type: 'uint256',
      },
    ],
    name: 'getClaim',
    outputs: [
      {
        components: [
          {
            internalType: 'address',
            name: 'target',
            type: 'address',
          },
          {
            internalType: 'bytes',
            name: 'data',
            type: 'bytes',
          },
          {
            internalType: 'uint8',
            name: 'shift',
            type: 'uint8',
          },
          {
            internalType: 'bool',
            name: 'atMost',
            type: 'bool',
          },
          {
            internalType: 'uint256',
            name: 'threshold',
            type: 'uint256',
          },
          {
            internalType: 'uint64',
            name: 'at',
            type: 'uint64',
          },
        ],
        internalType: 'struct Staketape.Claim',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'grace',
    outputs: [
      {
        internalType: 'uint64',
        name: '',
        type: 'uint64',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      {
        internalType: 'address',
        name: 'caller',
        type: 'address',
      },
      {
        components: [
          {
            internalType: 'address',
            name: 'target',
            type: 'address',
          },
          {
            internalType: 'bytes',
            name: 'data',
            type: 'bytes',
          },
          {
            internalType: 'uint8',
            name: 'shift',
            type: 'uint8',
          },
          {
            internalType: 'bool',
            name: 'atMost',
            type: 'bool',
          },
          {
            internalType: 'uint256',
            name: 'threshold',
            type: 'uint256',
          },
          {
            internalType: 'uint64',
            name: 'at',
            type: 'uint64',
          },
        ],
        internalType: 'struct Staketape.Claim',
        name: 'c',
        type: 'tuple',
      },
      {
        internalType: 'bytes32',
        name: 'salt',
        type: 'bytes32',
      },
    ],
    name: 'hashClaim',
    outputs: [
      {
        internalType: 'bytes32',
        name: '',
        type: 'bytes32',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'judgeWindow',
    outputs: [
      {
        internalType: 'uint64',
        name: '',
        type: 'uint64',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'netlistHash',
    outputs: [
      {
        internalType: 'bytes32',
        name: '',
        type: 'bytes32',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'processor',
    outputs: [
      {
        internalType: 'contract ITapeOutProcessor',
        name: '',
        type: 'address',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      {
        internalType: 'address',
        name: '',
        type: 'address',
      },
    ],
    name: 'records',
    outputs: [
      {
        internalType: 'uint32',
        name: 'calls',
        type: 'uint32',
      },
      {
        internalType: 'uint32',
        name: 'hits',
        type: 'uint32',
      },
      {
        internalType: 'uint32',
        name: 'misses',
        type: 'uint32',
      },
      {
        internalType: 'uint32',
        name: 'forfeits',
        type: 'uint32',
      },
      {
        internalType: 'uint32',
        name: 'voids',
        type: 'uint32',
      },
      {
        internalType: 'uint128',
        name: 'staked',
        type: 'uint128',
      },
      {
        internalType: 'uint128',
        name: 'burned',
        type: 'uint128',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      {
        internalType: 'uint256',
        name: '',
        type: 'uint256',
      },
    ],
    name: 'resolutions',
    outputs: [
      {
        internalType: 'uint256',
        name: 'measured',
        type: 'uint256',
      },
      {
        internalType: 'uint64',
        name: 'measuredAt',
        type: 'uint64',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      {
        internalType: 'uint256',
        name: 'id',
        type: 'uint256',
      },
    ],
    name: 'resolve',
    outputs: [
      {
        internalType: 'enum Staketape.State',
        name: 'outcome',
        type: 'uint8',
      },
    ],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [
      {
        internalType: 'uint256',
        name: 'id',
        type: 'uint256',
      },
      {
        components: [
          {
            internalType: 'address',
            name: 'target',
            type: 'address',
          },
          {
            internalType: 'bytes',
            name: 'data',
            type: 'bytes',
          },
          {
            internalType: 'uint8',
            name: 'shift',
            type: 'uint8',
          },
          {
            internalType: 'bool',
            name: 'atMost',
            type: 'bool',
          },
          {
            internalType: 'uint256',
            name: 'threshold',
            type: 'uint256',
          },
          {
            internalType: 'uint64',
            name: 'at',
            type: 'uint64',
          },
        ],
        internalType: 'struct Staketape.Claim',
        name: 'c',
        type: 'tuple',
      },
      {
        internalType: 'bytes32',
        name: 'salt',
        type: 'bytes32',
      },
    ],
    name: 'reveal',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [],
    name: 'width',
    outputs: [
      {
        internalType: 'uint32',
        name: '',
        type: 'uint32',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'withdraw',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [],
    name: 'withdrawBurned',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [
      {
        internalType: 'address',
        name: '',
        type: 'address',
      },
    ],
    name: 'withdrawable',
    outputs: [
      {
        internalType: 'uint256',
        name: '',
        type: 'uint256',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
