import { readFileSync } from "node:fs";
import { network } from "hardhat";

const { ethers } = await network.create({ network: "localhost" });

// 1. Find the deployed contract (the address was saved by Ignition).
const deployed = JSON.parse(
  readFileSync("ignition/deployments/chain-31337/deployed_addresses.json", "utf8"),
);
const address = deployed["DatasetRegistryModule#DatasetRegistry"];
const registry = await ethers.getContractAt("DatasetRegistry", address);

// 2. Pretend these are two CSV files. The second has ONE value changed.
const originalCsv = "id,city,temp\n1,Karachi,32\n2,Lahore,38\n";
const tamperedCsv = "id,city,temp\n1,Karachi,32\n2,Lahore,99\n";

const originalHash = ethers.keccak256(ethers.toUtf8Bytes(originalCsv));
const tamperedHash = ethers.keccak256(ethers.toUtf8Bytes(tamperedCsv));

// 3. Register the original, using account #1 as the researcher.
const [, researcher] = await ethers.getSigners();

if (await registry.isRegistered(originalHash)) {
  console.log("Already registered, skipping.");
} else {
  const tx = await registry.connect(researcher).registerDataset({
    datasetHash: originalHash,
    parentHash: ethers.ZeroHash,
    merkleRoot: ethers.ZeroHash, // we will add real Merkle roots in the frontend stage
    rowCount: 2,
    name: "Weather Data",
    description: "Test dataset",
    manifestURI: "",
  });
  await tx.wait();
  console.log("Registered by:", researcher.address);
}

// 4. Verify both files, like the website will.
const [exists1, revoked1, data1] = await registry.verifyDataset(originalHash);
console.log("\nOriginal file -> exists:", exists1, "| revoked:", revoked1, "| owner:", data1.owner);

const [exists2] = await registry.verifyDataset(tamperedHash);
console.log("Tampered file -> exists:", exists2);