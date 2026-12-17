import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    env: {
      NODE_ENV: "test", ADMIN_PASSWORD: "senha-de-teste", SESSION_SECRET: "segredo-de-teste-com-32-caracteres!!",
      TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://olv:olv@localhost:5432/olv_test",
    },
    fileParallelism: false, testTimeout: 20_000,
  },
});
