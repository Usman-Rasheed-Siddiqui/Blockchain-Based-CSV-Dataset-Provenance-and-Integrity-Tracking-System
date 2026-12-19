// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title DatasetStorage
/// @notice The "parent" contract. It holds the data that every other module
///         shares: the Dataset struct, the mapping, and the onlyOwner modifier.
abstract contract DatasetStorage {

    // One record for every registered CSV file.
    struct Dataset {
        address owner;        // who registered it (address(0) means "not registered")
        uint64 registeredAt;  // time of registration
        uint64 revokedAt;     // 0 = still active, otherwise the time it was revoked
        bytes32 parentHash;   // hash of the previous version (0 = original file)
        bytes32 merkleRoot;   // fingerprint of all the rows (see RowVerification)
        uint32 rowCount;      // number of rows in the CSV
        string name;
        string description;
        string manifestURI;   // link to the off-chain list of row hashes
        string revokeReason;
    }

    // The values the user sends when registering a dataset.
    struct RegisterInput {
        bytes32 datasetHash;
        bytes32 parentHash;
        bytes32 merkleRoot;
        uint32 rowCount;
        string name;
        string description;
        string manifestURI;
    }

    // file hash => its record
    // "internal" means: this contract and the contracts that inherit it can use it.
    mapping(bytes32 => Dataset) internal datasets;

    function _exists(bytes32 _datasetHash) internal view returns (bool) {
        return datasets[_datasetHash].owner != address(0);
    }

    modifier onlyOwner(bytes32 _datasetHash) {
        require(_exists(_datasetHash), "Dataset not registered");
        require(datasets[_datasetHash].owner == msg.sender, "Only owner");
        _;
    }
}
