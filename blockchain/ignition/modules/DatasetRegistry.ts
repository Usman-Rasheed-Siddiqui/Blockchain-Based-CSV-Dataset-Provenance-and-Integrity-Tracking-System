import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("DatasetRegistryModule", (m) => {
  const registry = m.contract("DatasetRegistry");

  return { registry };
});