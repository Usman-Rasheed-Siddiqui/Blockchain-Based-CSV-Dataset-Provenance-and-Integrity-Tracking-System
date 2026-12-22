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
  const [owner, alice, bob] = await ethers.getSigners();

  await registry.connect(alice).registerDataset({
    datasetHash: DATASET_HASH,
    parentHash: ethers.ZeroHash,
    merkleRoot: hashOf("merkle-root-v1"),
    rowCount: 100,
    name: "Weather Data",
    description: "Daily weather of Karachi",
    manifestURI: "ipfs://example-manifest",
  });

  return { registry, owner, alice, bob };
}

describe("DatasetRevocation", function () {
  // ---------- NORMAL CASES ----------
  describe("revoking a dataset (normal cases)", function () {
    it("lets the owner revoke and saves the time and reason", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await registry
        .connect(alice)
        .revokeDataset(DATASET_HASH, "Found errors in row 40");

      const blockTime = await networkHelpers.time.latest();
      const [exists, revoked, dataset] =
        await registry.verifyDataset(DATASET_HASH);
      expect(exists).to.equal(true); // the record is NOT deleted
      expect(revoked).to.equal(true);
      expect(dataset.revokedAt).to.equal(BigInt(blockTime));
      expect(dataset.revokeReason).to.equal("Found errors in row 40");
    });

    it("emits the DatasetRevoked event", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.connect(alice).revokeDataset(DATASET_HASH, "Wrong data"),
      )
        .to.emit(registry, "DatasetRevoked")
        .withArgs(DATASET_HASH, alice.address, "Wrong data");
    });

    it("keeps the other details after revoking", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await registry.connect(alice).revokeDataset(DATASET_HASH, "Wrong data");

      const [, , dataset] = await registry.verifyDataset(DATASET_HASH);
      expect(dataset.owner).to.equal(alice.address);
      expect(dataset.name).to.equal("Weather Data");
      expect(dataset.rowCount).to.equal(100n);
    });

    it("a dataset is not revoked until the owner revokes it", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const [, revoked, dataset] = await registry.verifyDataset(DATASET_HASH);
      expect(revoked).to.equal(false);
      expect(dataset.revokedAt).to.equal(0n);
    });
  });

  // ---------- BOUNDARY CASES ----------
  describe("boundary cases", function () {
    it("accepts an empty reason", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await registry.connect(alice).revokeDataset(DATASET_HASH, "");

      const [, revoked] = await registry.verifyDataset(DATASET_HASH);
      expect(revoked).to.equal(true);
    });
  });

  // ---------- INVALID CASES ----------
  describe("invalid cases (should revert)", function () {
    it("rejects a revoke from someone who is not the owner", async function () {
      const { registry, bob } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.connect(bob).revokeDataset(DATASET_HASH, "I want it gone"),
      ).to.be.revertedWith("Only owner");

      const [, revoked] = await registry.verifyDataset(DATASET_HASH);
      expect(revoked).to.equal(false); // nothing changed
    });

    it("rejects revoking a dataset that is not registered", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.connect(alice).revokeDataset(hashOf("unknown"), "No such file"),
      ).to.be.revertedWith("Dataset not registered");
    });

    it("rejects revoking twice", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await registry.connect(alice).revokeDataset(DATASET_HASH, "First time");
      await expect(
        registry.connect(alice).revokeDataset(DATASET_HASH, "Second time"),
      ).to.be.revertedWith("Already revoked");

      // The first reason is kept.
      const [, , dataset] = await registry.verifyDataset(DATASET_HASH);
      expect(dataset.revokeReason).to.equal("First time");
    });
  });

  // ---------- REINSTATING (undoing a revoke) ----------
  describe("reinstating a dataset", function () {
    it("lets the owner bring a revoked dataset back", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      await registry.connect(alice).revokeDataset(DATASET_HASH, "Found errors");

      await registry.connect(alice).reinstateDataset(DATASET_HASH);

      const [exists, revoked, dataset] = await registry.verifyDataset(DATASET_HASH);
      expect(exists).to.equal(true);
      expect(revoked).to.equal(false);
      expect(dataset.revokedAt).to.equal(0n);
      expect(dataset.revokeReason).to.equal(""); // cleared in the record
      expect(dataset.name).to.equal("Weather Data"); // everything else is untouched
      expect(dataset.owner).to.equal(alice.address);
    });

    it("emits the DatasetReinstated event", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      await registry.connect(alice).revokeDataset(DATASET_HASH, "Found errors");

      await expect(registry.connect(alice).reinstateDataset(DATASET_HASH))
        .to.emit(registry, "DatasetReinstated")
        .withArgs(DATASET_HASH, alice.address);
    });

    it("can be revoked again after being reinstated, with a new reason", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      await registry.connect(alice).revokeDataset(DATASET_HASH, "First reason");
      await registry.connect(alice).reinstateDataset(DATASET_HASH);

      await registry.connect(alice).revokeDataset(DATASET_HASH, "Second reason");

      const [, revoked, dataset] = await registry.verifyDataset(DATASET_HASH);
      expect(revoked).to.equal(true);
      expect(dataset.revokeReason).to.equal("Second reason");
    });

    it("keeps the whole history in the event log", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      await registry.connect(alice).revokeDataset(DATASET_HASH, "First reason");
      await registry.connect(alice).reinstateDataset(DATASET_HASH);
      await registry.connect(alice).revokeDataset(DATASET_HASH, "Second reason");

      const revokes = await registry.queryFilter(registry.filters.DatasetRevoked(DATASET_HASH));
      const reinstates = await registry.queryFilter(registry.filters.DatasetReinstated(DATASET_HASH));
      expect(revokes.map((e) => e.args.reason)).to.deep.equal(["First reason", "Second reason"]);
      expect(reinstates.length).to.equal(1);
    });

    it("rejects reinstating a dataset that is not revoked", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.connect(alice).reinstateDataset(DATASET_HASH),
      ).to.be.revertedWith("Not revoked");
    });

    it("rejects reinstating twice", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      await registry.connect(alice).revokeDataset(DATASET_HASH, "Oops");
      await registry.connect(alice).reinstateDataset(DATASET_HASH);

      await expect(
        registry.connect(alice).reinstateDataset(DATASET_HASH),
      ).to.be.revertedWith("Not revoked");
    });

    it("rejects a reinstate from someone who is not the owner", async function () {
      const { registry, alice, bob } = await networkHelpers.loadFixture(deployFixture);
      await registry.connect(alice).revokeDataset(DATASET_HASH, "Errors");

      await expect(
        registry.connect(bob).reinstateDataset(DATASET_HASH),
      ).to.be.revertedWith("Only owner");

      const [, revoked] = await registry.verifyDataset(DATASET_HASH);
      expect(revoked).to.equal(true); // still revoked
    });

    it("rejects reinstating a dataset that is not registered", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.connect(alice).reinstateDataset(hashOf("unknown")),
      ).to.be.revertedWith("Dataset not registered");
    });
  });
});
