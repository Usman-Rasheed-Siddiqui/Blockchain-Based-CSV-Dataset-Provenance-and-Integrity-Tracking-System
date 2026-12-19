import { network } from "hardhat";

const { ethers } = await network.create({ network: "localhost" });

const ADDRESS = "0x5FbDB2315678afecb367f032d93F642f64180aa3";

const counter = await ethers.getContractAt("Counter", ADDRESS);

// READ: a call, free, no signature
console.log("x before:", await counter.x());

// WRITE: a transaction, signed by Account #0
const tx = await counter.inc();
await tx.wait();

console.log("x after:", await counter.x());