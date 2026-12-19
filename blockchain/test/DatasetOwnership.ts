import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();

function hashOf(text: string): string {
  return ethers.keccak256(ethers.toUtf8Bytes(text));
}

const DATASET_HASH = hashOf("csv-file-v1");

// Deploys a fresh contract and registers one dataset owned by Alice.
async function deployFixture() {
  const registry = await ethers.deployContract("DatasetRegistry");
  const [owner, alice, bob, carol] = await ethers.getSigners();

  await registry.connect(alice).registerDataset({
    datasetHash: DATASET_HASH,
    parentHash: ethers.ZeroHash,
    merkleRoot: hashOf("merkle-root-v1"),
    rowCount: 100,
    name: "Weather Data",
    description: "Daily weather of Karachi",
    manifestURI: "ipfs://example-manifest",
  });

  return { registry, owner, alice, bob, carol };
}

describe("DatasetOwnership", function () {
  // ---------- NORMAL CASES ----------
  describe("transferring ownership (normal cases)", function () {
    it("lets the owner hand the dataset to another account", async function () {
      const { registry, alice, bob } =
        await networkHelpers.loadFixture(deployFixture);

      await registry.connect(alice).transferOwnership(DATASET_HASH, bob.address);

      const [, , dataset] = await registry.verifyDataset(DATASET_HASH);
      expect(dataset.owner).to.equal(bob.address);
    });

    it("emits the OwnershipTransferred event", async function () {
      const { registry, alice, bob } =
        await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.connect(alice).transferOwnership(DATASET_HASH, bob.address),
      )
        .to.emit(registry, "OwnershipTransferred")
        .withArgs(DATASET_HASH, alice.address, bob.address);
    });

    it("the new owner gets the power, the old owner loses it", async function () {
      const { registry, alice, bob } =
        await networkHelpers.loadFixture(deployFixture);

      await registry.connect(alice).transferOwnership(DATASET_HASH, bob.address);

      // Alice (old owner) can no longer revoke.
      await expect(
        registry.connect(alice).revokeDataset(DATASET_HASH, "Too late"),
      ).to.be.revertedWith("Only owner");

      // Bob (new owner) can.
      await registry.connect(bob).revokeDataset(DATASET_HASH, "Mine now");
      const [, revoked] = await registry.verifyDataset(DATASET_HASH);
      expect(revoked).to.equal(true);
    });

    it("the new owner can pass it on again", async function () {
      const { registry, alice, bob, carol } =
        await networkHelpers.loadFixture(deployFixture);

      await registry.connect(alice).transferOwnership(DATASET_HASH, bob.address);
      await registry.connect(bob).transferOwnership(DATASET_HASH, carol.address);

      const [, , dataset] = await registry.verifyDataset(DATASET_HASH);
      expect(dataset.owner).to.equal(carol.address);
    });

    it("keeps the other details after a transfer", async function () {
      const { registry, alice, bob } =
        await networkHelpers.loadFixture(deployFixture);

      await registry.connect(alice).transferOwnership(DATASET_HASH, bob.address);

      const [, , dataset] = await registry.verifyDataset(DATASET_HASH);
      expect(dataset.name).to.equal("Weather Data");
      expect(dataset.rowCount).to.equal(100n);
      expect(dataset.merkleRoot).to.equal(hashOf("merkle-root-v1"));
    });
  });

  // ---------- BOUNDARY CASES ----------
  describe("boundary cases", function () {
    it("allows transferring to yourself (nothing changes)", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await registry
        .connect(alice)
        .transferOwnership(DATASET_HASH, alice.address);

      const [, , dataset] = await registry.verifyDataset(DATASET_HASH);
      expect(dataset.owner).to.equal(alice.address);
    });
  });

  // ---------- INVALID CASES ----------
  describe("invalid cases (should revert)", function () {
    it("rejects a transfer from someone who is not the owner", async function () {
      const { registry, alice, bob, carol } =
        await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.connect(bob).transferOwnership(DATASET_HASH, carol.address),
      ).to.be.revertedWith("Only owner");

      const [, , dataset] = await registry.verifyDataset(DATASET_HASH);
      expect(dataset.owner).to.equal(alice.address); // nothing changed
    });

    it("rejects transferring to the zero address", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry
          .connect(alice)
          .transferOwnership(DATASET_HASH, ethers.ZeroAddress),
      ).to.be.revertedWith("New owner is the zero address");
    });

    it("rejects transferring a dataset that is not registered", async function () {
      const { registry, alice, bob } =
        await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry
          .connect(alice)
          .transferOwnership(hashOf("unknown"), bob.address),
      ).to.be.revertedWith("Dataset not registered");
    });
  });
});
