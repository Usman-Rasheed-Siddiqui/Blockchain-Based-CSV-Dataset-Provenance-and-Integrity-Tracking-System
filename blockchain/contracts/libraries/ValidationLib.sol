// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title ValidationLib
/// @notice Small reusable checks, like MathLibrary in the course notes.
library ValidationLib {

    // true if the hash is all zeros (nothing was provided)
    function isEmptyHash(bytes32 _hash) internal pure returns (bool) {
        return _hash == bytes32(0);
    }

    // true if the text has no characters
    function isEmptyText(string calldata _text) internal pure returns (bool) {
        return bytes(_text).length == 0;
    }
}
