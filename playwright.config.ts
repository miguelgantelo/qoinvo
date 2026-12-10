import { defineConfig } from '@playwright/test'

// One retry: tests that click at screen coordinates through CDP occasionally miss when the machine is busy.
export default defineConfig({ testDir: 'tests/e2e', workers: 1, timeout: 30_000, retries: 1 })
