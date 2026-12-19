// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {DatasetRegistration} from "./modules/DatasetRegistration.sol";
import {DatasetLineage} from "./modules/DatasetLineage.sol";
import {DatasetRevocation} from "./modules/DatasetRevocation.sol";
import {DatasetOwnership} from "./modules/DatasetOwnership.sol";
import {RowVerification} from "./modules/RowVerification.sol";

/// @title DatasetRegistry
/// @notice The contract we deploy. It has no code of its own: it just inherits
///         all the modules, so each feature lives in its own file.
contract DatasetRegistry is
    DatasetRegistration,
    DatasetLineage,
    DatasetRevocation,
    DatasetOwnership,
    RowVerification
{
}
