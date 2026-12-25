import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export default defineConfig({
  timeout: 90000,
  expect: { timeout: 18000 },
  testDir: "e2e",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:39127",
    channel: process.env.ATLAS_TEST_CHROME || undefined,
    actionTimeout: 15000,
  },
  webServer: {
    command: "npm start -- -p 39127",
    url: "http://127.0.0.1:39127",
    env: { ATLAS_DATA_DIR: mkdtempSync(join(tmpdir(), "atlas-e2e-")) },
  },
});
