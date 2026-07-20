import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    env: {
      DATABASE_URL:
        process.env.DATABASE_URL ??
        "postgresql://whi:whi@localhost:5432/whi?schema=public",
      PUBLIC_BASE_URL: "http://localhost:4000",
      WEB_ORIGIN: "http://localhost:3000",
      ENDPOINT_TTL_HOURS: "48",
      API_PORT: "4000",
    },
  },
});
