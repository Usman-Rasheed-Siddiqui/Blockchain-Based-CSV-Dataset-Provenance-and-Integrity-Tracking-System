// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {DatasetStorage} from "../core/DatasetStorage.sol";

/// @title DatasetRevocation
/// @notice The owner can withdraw a dataset (for example, if it had errors).
///         The record is NOT deleted, it is only marked as revoked, so the
///         history stays on the blockchain.
abstract contract DatasetRevocation is DatasetStorage {

    event DatasetRevoked(
        bytes32 indexed datasetHash,
        address indexed by,
        string reason
    );

    function revokeDataset(bytes32 _datasetHash, string calldata _reason)
        external
        onlyOwner(_datasetHash)
    {
        require(datasets[_datasetHash].revokedAt == 0, "Already revoked");

        datasets[_datasetHash].revokedAt = uint64(block.timestamp);
        datasets[_datasetHash].revokeReason = _reason;

        emit DatasetRevoked(_datasetHash, msg.sender, _reason);
    }
}
