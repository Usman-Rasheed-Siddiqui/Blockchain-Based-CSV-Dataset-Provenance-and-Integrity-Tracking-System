// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {DatasetStorage} from "../core/DatasetStorage.sol";

/// @title DatasetLineage
/// @notice Version history. Every dataset can point to its parent (the older
///         version), so we can walk backwards: v3 -> v2 -> v1.
abstract contract DatasetLineage is DatasetStorage {

    // Returns [this dataset, its parent, its grandparent, ...]
    // _maxDepth stops the list from growing too long.
    function getLineage(bytes32 _datasetHash, uint256 _maxDepth)
        external
        view
        returns (bytes32[] memory)
    {
        require(_exists(_datasetHash), "Dataset not registered");

        // Step 1: count how many versions there are.
        uint256 depth = 1;
        bytes32 current = _datasetHash;

        while (depth < _maxDepth) {
            current = datasets[current].parentHash;
            if (current == bytes32(0)) {
                break;
            }
            depth++;
        }

        // Step 2: fill the list.
        bytes32[] memory chain = new bytes32[](depth);
        current = _datasetHash;

        for (uint256 i = 0; i < depth; i++) {
            chain[i] = current;
            current = datasets[current].parentHash;
        }

        return chain;
    }
}
