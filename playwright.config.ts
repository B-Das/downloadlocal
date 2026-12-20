import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  use: { channel: "chrome", baseURL: "http://127.0.0.1:8787" },
  webServer: {
    command: "npm.cmd run preview:worker",
    url: "http://127.0.0.1:8787",
    timeout: 90000,
  },
});
