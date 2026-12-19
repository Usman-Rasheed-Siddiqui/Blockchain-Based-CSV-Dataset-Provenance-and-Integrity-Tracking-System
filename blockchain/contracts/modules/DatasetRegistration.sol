// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {DatasetStorage} from "../core/DatasetStorage.sol";
import {ValidationLib} from "../libraries/ValidationLib.sol";

/// @title DatasetRegistration
/// @notice Save a dataset's hash on the blockchain, and look it up later.
abstract contract DatasetRegistration is DatasetStorage {

    event DatasetRegistered(
        bytes32 indexed datasetHash,
        address indexed owner,
        bytes32 indexed parentHash,
        string name,
        bytes32 merkleRoot,
        uint32 rowCount
    );

    function registerDataset(RegisterInput calldata _input) external {
        require(!ValidationLib.isEmptyHash(_input.datasetHash), "Hash is empty");
        require(!ValidationLib.isEmptyText(_input.name), "Name is empty");
        require(!_exists(_input.datasetHash), "Dataset already registered");

        // A new version must point to a parent that really exists.
        if (!ValidationLib.isEmptyHash(_input.parentHash)) {
            require(_exists(_input.parentHash), "Parent dataset not registered");
        }

        datasets[_input.datasetHash] = Dataset({
            owner: msg.sender,
            registeredAt: uint64(block.timestamp),
            revokedAt: 0,
            parentHash: _input.parentHash,
            merkleRoot: _input.merkleRoot,
            rowCount: _input.rowCount,
            name: _input.name,
            description: _input.description,
            manifestURI: _input.manifestURI,
            revokeReason: ""
        });

        emit DatasetRegistered(
            _input.datasetHash,
            msg.sender,
            _input.parentHash,
            _input.name,
            _input.merkleRoot,
            _input.rowCount
        );
    }

    function isRegistered(bytes32 _datasetHash) external view returns (bool) {
        return _exists(_datasetHash);
    }

    // The main function the website calls to check an uploaded file.
    // exists   = false  -> this exact file was never registered (or it was changed)
    // revoked  = true   -> the owner has withdrawn this dataset
    function verifyDataset(bytes32 _datasetHash)
        external
        view
        returns (bool exists, bool revoked, Dataset memory dataset)
    {
        dataset = datasets[_datasetHash];
        exists = dataset.owner != address(0);
        revoked = dataset.revokedAt != 0;
    }
}
