// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title MerkleLib
/// @notice Checks a Merkle proof. The idea: start from one row's hash, combine
///         it step by step with the "sibling" hashes in the proof, and see
///         whether you end up at the stored root.
library MerkleLib {

    function verify(
        bytes32[] calldata _proof,
        bytes32 _root,
        bytes32 _leaf
    )
        internal
        pure
        returns (bool)
    {
        bytes32 current = _leaf;

        for (uint256 i = 0; i < _proof.length; i++) {
            bytes32 sibling = _proof[i];

            // Always hash the smaller value first, so the order never matters.
            if (current <= sibling) {
                current = keccak256(abi.encodePacked(current, sibling));
            } else {
                current = keccak256(abi.encodePacked(sibling, current));
            }
        }

        return current == _root;
    }
}
