import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();

// Helper: turn any text into a bytes32 hash (like hashing a CSV file).
function hashOf(text: string): string {
  return ethers.keccak256(ethers.toUtf8Bytes(text));
}

// Helper: build the input object that registerDataset needs.
// Anything we pass in "changes" replaces the default value.
function makeInput(changes: Record<string, unknown> = {}) {
  return {
    datasetHash: hashOf("csv-file-v1"),
    parentHash: ethers.ZeroHash, // no parent = this is the first version
    merkleRoot: hashOf("merkle-root-v1"),
    rowCount: 100,
    name: "Weather Data",
    description: "Daily weather of Karachi",
    manifestURI: "ipfs://example-manifest",
    ...changes,
  };
}

// Runs before each test: deploys a fresh contract and gives us 3 accounts.
async function deployFixture() {
  const registry = await ethers.deployContract("DatasetRegistry");
  const [owner, alice, bob] = await ethers.getSigners();
  return { registry, owner, alice, bob };
}

describe("DatasetRegistration", function () {
  // ---------- NORMAL CASES ----------
  describe("registering a dataset (normal cases)", function () {
    it("saves the dataset details on-chain", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      const input = makeInput();

      await registry.connect(alice).registerDataset(input);

      const [exists, revoked, dataset] = await registry.verifyDataset(
        input.datasetHash,
      );
      expect(exists).to.equal(true);
      expect(revoked).to.equal(false);
      expect(dataset.owner).to.equal(alice.address); // msg.sender became owner
      expect(dataset.name).to.equal("Weather Data");
      expect(dataset.description).to.equal("Daily weather of Karachi");
      expect(dataset.merkleRoot).to.equal(input.merkleRoot);
      expect(dataset.rowCount).to.equal(100n);
      expect(dataset.manifestURI).to.equal("ipfs://example-manifest");
      expect(dataset.parentHash).to.equal(ethers.ZeroHash);
      expect(dataset.revokedAt).to.equal(0n);
    });

    it("saves the time it was registered", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      await registry.registerDataset(makeInput());

      const blockTime = await networkHelpers.time.latest();
      const [, , dataset] = await registry.verifyDataset(hashOf("csv-file-v1"));
      expect(dataset.registeredAt).to.equal(BigInt(blockTime));
    });

    it("emits the DatasetRegistered event", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      const input = makeInput();

      await expect(registry.connect(alice).registerDataset(input))
        .to.emit(registry, "DatasetRegistered")
        .withArgs(
          input.datasetHash,
          alice.address,
          input.parentHash,
          input.name,
          input.merkleRoot,
          input.rowCount,
        );
    });

    it("isRegistered is false before and true after", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);
      const input = makeInput();

      expect(await registry.isRegistered(input.datasetHash)).to.equal(false);
      await registry.registerDataset(input);
      expect(await registry.isRegistered(input.datasetHash)).to.equal(true);
    });

    it("lets different accounts register different datasets", async function () {
      const { registry, alice, bob } =
        await networkHelpers.loadFixture(deployFixture);

      const inputA = makeInput({ datasetHash: hashOf("file-A") });
      const inputB = makeInput({ datasetHash: hashOf("file-B") });
      await registry.connect(alice).registerDataset(inputA);
      await registry.connect(bob).registerDataset(inputB);

      const [, , a] = await registry.verifyDataset(inputA.datasetHash);
      const [, , b] = await registry.verifyDataset(inputB.datasetHash);
      expect(a.owner).to.equal(alice.address);
      expect(b.owner).to.equal(bob.address);
    });

    it("accepts a new version when the parent exists", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);
      const v1 = makeInput();
      const v2 = makeInput({
        datasetHash: hashOf("csv-file-v2"),
        parentHash: v1.datasetHash,
      });

      await registry.registerDataset(v1);
      await registry.registerDataset(v2);

      const [, , dataset] = await registry.verifyDataset(v2.datasetHash);
      expect(dataset.parentHash).to.equal(v1.datasetHash);
    });

    it("accepts a file with just one row changed (it has a new hash)", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      await registry.registerDataset(makeInput());
      // Same file, one cell edited -> completely different hash.
      await registry.registerDataset(
        makeInput({ datasetHash: hashOf("csv-file-v1-with-one-row-edited") }),
      );

      expect(
        await registry.isRegistered(hashOf("csv-file-v1-with-one-row-edited")),
      ).to.equal(true);
    });
  });

  // ---------- BOUNDARY CASES ----------
  describe("boundary cases", function () {
    it("accepts a dataset with 0 rows and empty optional text", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);
      const input = makeInput({
        rowCount: 0,
        description: "",
        manifestURI: "",
      });

      await registry.registerDataset(input);
      expect(await registry.isRegistered(input.datasetHash)).to.equal(true);
    });

    it("accepts the biggest rowCount (uint32 max)", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);
      const input = makeInput({ rowCount: 4294967295 });

      await registry.registerDataset(input);
      const [, , dataset] = await registry.verifyDataset(input.datasetHash);
      expect(dataset.rowCount).to.equal(4294967295n);
    });
  });

  // ---------- INVALID CASES ----------
  describe("invalid cases (should revert)", function () {
    it("rejects an empty hash", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.registerDataset(makeInput({ datasetHash: ethers.ZeroHash })),
      ).to.be.revertedWith("Hash is empty");
    });

    it("rejects an empty name", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.registerDataset(makeInput({ name: "" })),
      ).to.be.revertedWith("Name is empty");
    });

    it("rejects the same file registered twice", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      await registry.registerDataset(makeInput());
      await expect(registry.registerDataset(makeInput())).to.be.revertedWith(
        "Dataset already registered",
      );
    });

    it("rejects the same file with a different name or account", async function () {
      const { registry, alice, bob } =
        await networkHelpers.loadFixture(deployFixture);

      await registry.connect(alice).registerDataset(makeInput());

      // Bob uploads the exact same file but gives it a new name.
      await expect(
        registry
          .connect(bob)
          .registerDataset(makeInput({ name: "My Totally New Dataset" })),
      ).to.be.revertedWith("Dataset already registered");

      // The first registrant (Alice) is still the owner.
      const [, , dataset] = await registry.verifyDataset(hashOf("csv-file-v1"));
      expect(dataset.owner).to.equal(alice.address);
    });

    it("rejects a parent that is not registered", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.registerDataset(
          makeInput({ parentHash: hashOf("never-registered") }),
        ),
      ).to.be.revertedWith("Parent dataset not registered");
    });
  });

  // ---------- VERIFYING ----------
  describe("verifyDataset", function () {
    it("says exists = false for a file that was never registered", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const [exists, revoked] = await registry.verifyDataset(
        hashOf("unknown-file"),
      );
      expect(exists).to.equal(false);
      expect(revoked).to.equal(false);
    });
  });
});
