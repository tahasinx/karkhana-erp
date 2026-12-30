import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e", timeout: 60_000, workers: 1,
  use: { baseURL: "http://localhost:3000", viewport: { width: 1360, height: 860 }, timezoneId: "Asia/Dhaka",
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {} },
  webServer: { command: "npm run start", url: "http://localhost:3000/api/health", reuseExistingServer: true, env: { INSECURE_COOKIES: "true" } },
});
