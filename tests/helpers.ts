import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { reconcileUsage, type RawUsageRow, type ReconciledDataset } from "../src/usage.js";

const fixturePath = fileURLToPath(new URL("../service-usage.json", import.meta.url));

export function loadRawFixture(): RawUsageRow[] {
  return JSON.parse(readFileSync(fixturePath, "utf8")) as RawUsageRow[];
}

export function loadFixtureDataset(): ReconciledDataset {
  return reconcileUsage(loadRawFixture());
}
