import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();

function hashOf(text: string): string {
  return ethers.keccak256(ethers.toUtf8Bytes(text));
}

// ---------------------------------------------------------------------
// A small Merkle tree builder in TypeScript.
// The website will need the same code later, so this is a good preview.
//
// It follows the SAME rule as MerkleLib.sol: when two hashes are combined,
// the smaller one always goes first.
// ---------------------------------------------------------------------

// Hash of one CSV row. We hash twice so a row hash can never be mixed up
// with the hash of two combined hashes.
function leafOf(row: string): string {
  return ethers.keccak256(hashOf(row));
}

// Combine two hashes (smaller first).
function combine(a: string, b: string): string {
  return a.toLowerCase() <= b.toLowerCase()
    ? ethers.keccak256(ethers.concat([a, b]))
    : ethers.keccak256(ethers.concat([b, a]));
}

// Builds every level of the tree. levels[0] = the leaves, last level = [root].
function buildLevels(leaves: string[]): string[][] {
  const levels: string[][] = [leaves];
  while (levels[levels.length - 1].length > 1) {
    const current = levels[levels.length - 1];
    const next: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      if (i + 1 < current.length) {
        next.push(combine(current[i], current[i + 1]));
      } else {
        next.push(current[i]); // odd one out moves up unchanged
      }
    }
    levels.push(next);
  }
  return levels;
}

function getRoot(rows: string[]): string {
  const levels = buildLevels(rows.map(leafOf));
  return levels[levels.length - 1][0];
}

// The proof for one row = the "sibling" hash at every level on the way up.
function getProof(rows: string[], rowIndex: number): string[] {
  const levels = buildLevels(rows.map(leafOf));
  const proof: string[] = [];
  let index = rowIndex;
  for (let level = 0; level < levels.length - 1; level++) {
    const siblingIndex = index % 2 === 0 ? index + 1 : index - 1;
    if (siblingIndex < levels[level].length) {
      proof.push(levels[level][siblingIndex]);
    }
    index = Math.floor(index / 2);
  }
  return proof;
}

// ---------------------------------------------------------------------

const FILE_HASH = hashOf("csv-file-v1");

// 5 rows on purpose: an odd number is the trickiest case for a tree.
const ROWS = [
  "1,Karachi,32,humid",
  "2,Lahore,38,sunny",
  "3,Islamabad,30,cloudy",
  "4,Quetta,25,windy",
  "5,Peshawar,35,sunny",
];

async function registerWithRoot(
  registry: any,
  signer: any,
  datasetHash: string,
  merkleRoot: string,
  rowCount: number,
) {
  await registry.connect(signer).registerDataset({
    datasetHash,
    parentHash: ethers.ZeroHash,
    merkleRoot,
    rowCount,
    name: "Weather Data",
    description: "",
    manifestURI: "",
  });
}

// Deploys a fresh contract and registers the 5-row dataset.
async function deployFixture() {
  const registry = await ethers.deployContract("DatasetRegistry");
  const [owner, alice, bob] = await ethers.getSigners();

  await registerWithRoot(registry, alice, FILE_HASH, getRoot(ROWS), ROWS.length);

  return { registry, owner, alice, bob };
}

describe("RowVerification", function () {
  // ---------- NORMAL CASES ----------
  describe("verifyRow (normal cases)", function () {
    it("accepts every real row with its own proof", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      for (let i = 0; i < ROWS.length; i++) {
        const result = await registry.verifyRow(
          FILE_HASH,
          leafOf(ROWS[i]),
          getProof(ROWS, i),
        );
        expect(result, `row ${i + 1} should verify`).to.equal(true);
      }
    });

    it("works for an even number of rows (4)", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      const rows = ROWS.slice(0, 4);
      const hash = hashOf("four-row-file");
      await registerWithRoot(registry, alice, hash, getRoot(rows), 4);

      for (let i = 0; i < rows.length; i++) {
        expect(
          await registry.verifyRow(hash, leafOf(rows[i]), getProof(rows, i)),
        ).to.equal(true);
      }
    });

    it("works for a bigger file (100 rows)", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      const rows = Array.from({ length: 100 }, (_, i) => `${i},value-${i}`);
      const hash = hashOf("hundred-row-file");
      await registerWithRoot(registry, alice, hash, getRoot(rows), 100);

      // Check a few rows: first, middle, last.
      for (const i of [0, 49, 99]) {
        expect(
          await registry.verifyRow(hash, leafOf(rows[i]), getProof(rows, i)),
        ).to.equal(true);
      }
    });

    it("lets anyone check a row, not only the owner", async function () {
      const { registry, bob } = await networkHelpers.loadFixture(deployFixture);

      const result = await registry
        .connect(bob)
        .verifyRow(FILE_HASH, leafOf(ROWS[2]), getProof(ROWS, 2));
      expect(result).to.equal(true);
    });

    it("still works after the dataset is revoked", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      await registry.connect(alice).revokeDataset(FILE_HASH, "Test");

      expect(
        await registry.verifyRow(FILE_HASH, leafOf(ROWS[0]), getProof(ROWS, 0)),
      ).to.equal(true);
    });
  });

  // ---------- BOUNDARY CASES ----------
  describe("boundary cases", function () {
    it("a file with ONE row has an empty proof", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      const rows = ["only-one-row"];
      const hash = hashOf("one-row-file");
      await registerWithRoot(registry, alice, hash, getRoot(rows), 1);

      expect(getProof(rows, 0)).to.deep.equal([]);
      expect(await registry.verifyRow(hash, leafOf(rows[0]), [])).to.equal(true);
    });

    it("a file with TWO rows has a proof of one hash", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);
      const rows = ROWS.slice(0, 2);
      const hash = hashOf("two-row-file");
      await registerWithRoot(registry, alice, hash, getRoot(rows), 2);

      expect(getProof(rows, 1)).to.have.length(1);
      expect(
        await registry.verifyRow(hash, leafOf(rows[1]), getProof(rows, 1)),
      ).to.equal(true);
    });
  });

  // ---------- INVALID CASES (return false, they do not revert) ----------
  describe("invalid cases (should return false)", function () {
    it("rejects a row that was changed", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      // Row 2 with the temperature edited from 38 to 99.
      const tampered = leafOf("2,Lahore,99,sunny");

      expect(
        await registry.verifyRow(FILE_HASH, tampered, getProof(ROWS, 1)),
      ).to.equal(false);
    });

    it("rejects a row that was never in the file", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      expect(
        await registry.verifyRow(
          FILE_HASH,
          leafOf("9,Moon,-100,dark"),
          getProof(ROWS, 0),
        ),
      ).to.equal(false);
    });

    it("rejects a real row with the proof of a different row", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      expect(
        await registry.verifyRow(FILE_HASH, leafOf(ROWS[0]), getProof(ROWS, 3)),
      ).to.equal(false);
    });

    it("rejects a real row with an empty proof (when the file has many rows)", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      expect(
        await registry.verifyRow(FILE_HASH, leafOf(ROWS[0]), []),
      ).to.equal(false);
    });

    it("rejects a proof with one hash changed", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      const proof = getProof(ROWS, 0);
      proof[0] = hashOf("fake-sibling");

      expect(
        await registry.verifyRow(FILE_HASH, leafOf(ROWS[0]), proof),
      ).to.equal(false);
    });

    it("rejects a row that belongs to a different dataset", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      const otherRows = ["a,1", "b,2", "c,3", "d,4"];
      const otherHash = hashOf("other-file");
      await registerWithRoot(registry, alice, otherHash, getRoot(otherRows), 4);

      // A genuine row of the first file, checked against the second file.
      expect(
        await registry.verifyRow(otherHash, leafOf(ROWS[0]), getProof(ROWS, 0)),
      ).to.equal(false);
    });

    it("returns false for a dataset that is not registered", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      expect(
        await registry.verifyRow(
          hashOf("unknown-file"),
          leafOf(ROWS[0]),
          getProof(ROWS, 0),
        ),
      ).to.equal(false);
    });

    it("returns false for a dataset registered without a merkleRoot", async function () {
      const { registry, alice } = await networkHelpers.loadFixture(deployFixture);

      const hash = hashOf("no-root-file");
      await registerWithRoot(registry, alice, hash, ethers.ZeroHash, 0);

      expect(
        await registry.verifyRow(hash, leafOf(ROWS[0]), getProof(ROWS, 0)),
      ).to.equal(false);
    });
  });
});
