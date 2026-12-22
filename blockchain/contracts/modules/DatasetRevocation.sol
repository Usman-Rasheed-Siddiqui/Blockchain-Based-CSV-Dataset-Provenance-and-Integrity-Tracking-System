// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {DatasetStorage} from "../core/DatasetStorage.sol";

/// @title DatasetRevocation
/// @notice The owner can withdraw a dataset (for example, if it had errors),
///         and can bring it back later. The record is NOT deleted, it is only
///         marked as revoked, and every revoke and reinstate is kept in the
///         blockchain's event log, so the full history can always be read.
abstract contract DatasetRevocation is DatasetStorage {

    event DatasetRevoked(
        bytes32 indexed datasetHash,
        address indexed by,
        string reason
    );

    event DatasetReinstated(
        bytes32 indexed datasetHash,
        address indexed by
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

    /// @notice Undo a revoke. The dataset counts as active again. The old
    ///         reason is cleared here, but it stays in the DatasetRevoked event.
    function reinstateDataset(bytes32 _datasetHash)
        external
        onlyOwner(_datasetHash)
    {
        require(datasets[_datasetHash].revokedAt != 0, "Not revoked");

        datasets[_datasetHash].revokedAt = 0;
        datasets[_datasetHash].revokeReason = "";

        emit DatasetReinstated(_datasetHash, msg.sender);
    }
}
