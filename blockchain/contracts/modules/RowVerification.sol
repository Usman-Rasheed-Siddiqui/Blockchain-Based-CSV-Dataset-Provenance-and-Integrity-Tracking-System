// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {DatasetStorage} from "../core/DatasetStorage.sol";
import {MerkleLib} from "../libraries/MerkleLib.sol";

/// @title RowVerification
/// @notice Checks ONE row of a CSV against the fingerprint (merkleRoot) that was
///         saved when the dataset was registered.
abstract contract RowVerification is DatasetStorage {

    // _leaf  = the hash of the row we want to check
    // _proof = the short list of hashes that links this row to the root
    // Returns true if the row really belongs to the registered dataset.
    function verifyRow(
        bytes32 _datasetHash,
        bytes32 _leaf,
        bytes32[] calldata _proof
    )
        external
        view
        returns (bool)
    {
        bytes32 root = datasets[_datasetHash].merkleRoot;

        if (root == bytes32(0)) {
            return false;
        }

        return MerkleLib.verify(_proof, root, _leaf);
    }
}
