import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();

function hashOf(text: string): string {
  return ethers.keccak256(ethers.toUtf8Bytes(text));
}

const V1 = hashOf("csv-file-v1");
const V2 = hashOf("csv-file-v2");
const V3 = hashOf("csv-file-v3");
const V4 = hashOf("csv-file-v4");

// Helper: builds the input for registerDataset.
function makeInput(datasetHash: string, parentHash: string, name: string) {
  return {
    datasetHash,
    parentHash,
    merkleRoot: hashOf("merkle-" + name),
    rowCount: 100,
    name,
    description: "",
    manifestURI: "",
  };
}

// Deploys a fresh contract and registers a chain of 3 versions:
// v3 -> v2 -> v1   (v1 has no parent)
// Also registers v4 as a SEPARATE dataset with no parent.
async function deployFixture() {
  const registry = await ethers.deployContract("DatasetRegistry");
  const [owner, alice] = await ethers.getSigners();

  await registry.connect(alice).registerDataset(makeInput(V1, ethers.ZeroHash, "v1"));
  await registry.connect(alice).registerDataset(makeInput(V2, V1, "v2"));
  await registry.connect(alice).registerDataset(makeInput(V3, V2, "v3"));
  await registry.connect(alice).registerDataset(makeInput(V4, ethers.ZeroHash, "v4"));

  return { registry, owner, alice };
}

describe("DatasetLineage", function () {
  // ---------- NORMAL CASES ----------
  describe("getLineage (normal cases)", function () {
    it("returns the whole history, newest first", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const lineage = await registry.getLineage(V3, 10);

      expect(lineage).to.deep.equal([V3, V2, V1]);
    });

    it("starting from the middle only goes backwards", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const lineage = await registry.getLineage(V2, 10);

      expect(lineage).to.deep.equal([V2, V1]);
    });

    it("returns just the dataset itself when it has no parent", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const lineage = await registry.getLineage(V1, 10);
      expect(lineage).to.deep.equal([V1]);

      const separate = await registry.getLineage(V4, 10);
      expect(separate).to.deep.equal([V4]);
    });

    it("grows when a newer version is added", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      const V5 = hashOf("csv-file-v5");
      await registry.connect(alice).registerDataset(makeInput(V5, V3, "v5"));

      const lineage = await registry.getLineage(V5, 10);
      expect(lineage).to.deep.equal([V5, V3, V2, V1]);
    });

    it("still works for a revoked dataset (history is kept)", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await registry.connect(alice).revokeDataset(V2, "Errors found");

      const lineage = await registry.getLineage(V3, 10);
      expect(lineage).to.deep.equal([V3, V2, V1]);
    });
  });

  // ---------- BOUNDARY CASES ----------
  describe("boundary cases (_maxDepth)", function () {
    it("_maxDepth = 1 returns only the dataset itself", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const lineage = await registry.getLineage(V3, 1);
      expect(lineage).to.deep.equal([V3]);
    });

    it("_maxDepth = 2 returns the dataset and its parent", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const lineage = await registry.getLineage(V3, 2);
      expect(lineage).to.deep.equal([V3, V2]);
    });

    it("_maxDepth equal to the real length returns everything", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const lineage = await registry.getLineage(V3, 3);
      expect(lineage).to.deep.equal([V3, V2, V1]);
    });

    it("_maxDepth bigger than the real length stops at the first version", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const lineage = await registry.getLineage(V3, 1000);
      expect(lineage).to.deep.equal([V3, V2, V1]);
    });

    it("_maxDepth = 0 still returns the dataset itself", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const lineage = await registry.getLineage(V3, 0);
      expect(lineage).to.deep.equal([V3]);
    });
  });

  // ---------- INVALID CASES ----------
  describe("invalid cases (should revert)", function () {
    it("rejects a dataset that is not registered", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      await expect(
        registry.getLineage(hashOf("unknown"), 10),
      ).to.be.revertedWith("Dataset not registered");
    });
  });
});
