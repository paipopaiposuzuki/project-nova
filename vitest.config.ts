import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['shared/test/**/*.test.ts', 'server/test/**/*.test.ts', 'client/test/**/*.test.ts'],
    // サーバーのテストは同じポートでサーバーを立てるので、ファイルを順番に走らせる
    fileParallelism: false,
  },
});
