// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {DatasetStorage} from "../core/DatasetStorage.sol";

/// @title DatasetOwnership
/// @notice The owner can hand a dataset record over to another address.
abstract contract DatasetOwnership is DatasetStorage {

    event OwnershipTransferred(
        bytes32 indexed datasetHash,
        address indexed from,
        address indexed to
    );

    function transferOwnership(bytes32 _datasetHash, address _newOwner)
        external
        onlyOwner(_datasetHash)
    {
        require(_newOwner != address(0), "New owner is the zero address");

        address previousOwner = datasets[_datasetHash].owner;
        datasets[_datasetHash].owner = _newOwner;

        emit OwnershipTransferred(_datasetHash, previousOwner, _newOwner);
    }
}
