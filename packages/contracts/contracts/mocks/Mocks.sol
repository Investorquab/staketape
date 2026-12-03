// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @dev Test-only stand-in for a TapeOut processor: stores NAND-only netlists and evaluates
/// them exactly as TAP-02 defines (signals 0/1 constants, then inputs, one signal per NAND,
/// outputs = last nOut signals, LSB-first packing).
contract MockProcessor {
    struct Circuit {
        bytes netlist;
        uint32 nIn;
        uint32 nOut;
        uint32 nState;
    }
    mapping(uint256 => Circuit) internal circuits;
    uint256 public nextId = 1;
    /// @dev Extra loop iterations per eval, to model an expensive processor in gas tests.
    uint256 public burn;

    function setBurn(uint256 n) external {
        burn = n;
    }

    function tapeout(bytes calldata netlist, uint32 nIn, uint32 nOut) external returns (uint256 id) {
        require(netlist.length % 7 == 0, "NAND-only mock");
        id = nextId++;
        circuits[id] = Circuit(netlist, nIn, nOut, 0);
    }

    /// @dev For tests of the "latch circuits are rejected" path.
    function setState(uint256 id, uint32 nState) external {
        circuits[id].nState = nState;
    }

    function circuitInfo(uint256 id) external view returns (uint32, uint32, uint32, uint32) {
        Circuit storage c = circuits[id];
        require(c.nOut != 0, "no circuit");
        return (c.nIn, c.nOut, c.nState, uint32(c.netlist.length / 7));
    }

    function netlist(uint256 id) external view returns (bytes memory) {
        return circuits[id].netlist;
    }

    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory out) {
        Circuit storage c = circuits[id];
        require(c.nOut != 0, "no circuit");
        require(c.nState == 0, "has latch: use step");
        for (uint256 k = burn; k > 0; k--) {}
        bytes memory nl = c.netlist;
        uint256 nGates = nl.length / 7;
        uint256 nSig = 2 + c.nIn + nGates;
        bool[] memory s = new bool[](nSig);
        s[1] = true;
        for (uint256 i = 0; i < c.nIn; i++) {
            uint256 byteIdx = i >> 3;
            s[2 + i] = byteIdx < inputs.length && (uint8(inputs[byteIdx]) >> (i & 7)) & 1 == 1;
        }
        for (uint256 g = 0; g < nGates; g++) {
            uint256 o = g * 7;
            uint256 a = (uint256(uint8(nl[o + 1])) << 16) | (uint256(uint8(nl[o + 2])) << 8) | uint8(nl[o + 3]);
            uint256 b = (uint256(uint8(nl[o + 4])) << 16) | (uint256(uint8(nl[o + 5])) << 8) | uint8(nl[o + 6]);
            s[2 + c.nIn + g] = !(s[a] && s[b]);
        }
        out = new bytes((c.nOut + 7) / 8);
        for (uint256 j = 0; j < c.nOut; j++) {
            if (s[nSig - c.nOut + j]) out[j >> 3] |= bytes1(uint8(1 << (j & 7)));
        }
    }
}

contract MockFactory {
    mapping(address => bool) public isCPU;

    function setCPU(address cpu, bool ok) external {
        isCPU[cpu] = ok;
    }
}

/// @dev A settable on-chain metric. `mode`: 0 = normal, 1 = revert, 2 = short return, 3 = gas bomb.
contract MockMetric {
    uint256 public value;
    uint8 public mode;

    function set(uint256 v) external {
        value = v;
    }

    function setMode(uint8 m) external {
        mode = m;
    }

    function read() external view returns (uint256) {
        if (mode == 1) revert("metric down");
        if (mode == 2) {
            assembly {
                mstore(0, 1)
                return(0, 16)
            }
        }
        if (mode == 3) {
            while (true) {}
        }
        return value;
    }
}

/// @dev A caller contract that refuses ETH, to prove a hostile caller cannot block resolution.
contract RefusingCaller {
    function commit(address st, bytes32 h, uint64 openTime) external payable returns (uint256) {
        (bool ok, bytes memory ret) = st.call{value: msg.value}(
            abi.encodeWithSignature("commit(bytes32,uint64)", h, openTime)
        );
        require(ok, "commit failed");
        return abi.decode(ret, (uint256));
    }

    function withdrawFrom(address st) external {
        (bool ok, ) = st.call(abi.encodeWithSignature("withdraw()"));
        require(ok, "withdraw failed");
    }

    receive() external payable {
        revert("no thanks");
    }
}
