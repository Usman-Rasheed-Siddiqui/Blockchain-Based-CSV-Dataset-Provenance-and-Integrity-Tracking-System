# Blockchain (Hardhat 3 + ethers)

The smart contract behind Verichain. `DatasetRegistry` is built from small modules:

| File | Job |
| --- | --- |
| `contracts/core/DatasetStorage.sol` | the saved data (one record per dataset hash) |
| `contracts/modules/DatasetRegistration.sol` | register a dataset or a new version |
| `contracts/modules/DatasetLineage.sol` | versions (`parentHash`) |
| `contracts/modules/DatasetOwnership.sol` | owner checks |
| `contracts/modules/RowVerification.sol` | check one row against the Merkle root |
| `contracts/modules/DatasetRevocation.sol` | revoke and reinstate, with a reason |
| `contracts/libraries/` | Merkle and validation helpers |

## Commands

```shell
npx hardhat test                      # run all contract tests
npx hardhat node                      # start a local test blockchain (forgets everything when stopped)
npx hardhat ignition deploy ignition/modules/DatasetRegistry.ts --network localhost --reset
```

`scripts/interact.ts` is a small example that registers and verifies a file from the command line.

The compiled contract (`artifacts/`) and the deployment records (`ignition/deployments/`) are rebuilt on every
compile and deploy, so they are not kept in git.
