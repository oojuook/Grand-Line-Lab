import {defineConfig} from 'vitest/config';
export default defineConfig({test: {include: ['tests/backend/**/*.test.ts'], environment: 'node', pool: 'forks', maxWorkers: 1, minWorkers: 1, fileParallelism: false, testTimeout: 30000, hookTimeout: 30000}});
