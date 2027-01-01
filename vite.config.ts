import { tmpdir } from 'node:os';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { localBackend } from './dev/vite-local-backend.mjs';

export default defineConfig({
  plugins: [react(), localBackend()],
  // Scratch files go to the system temp folder, not into the project. Besides
  // being tidy, this avoids Windows' "Controlled folder access" blocking them.
  cacheDir: join(tmpdir(), 'exact-card-game-vite'),
  test: {
    fsModuleCache: false,
    include: ['tests/db/**/*.test.ts', 'src/**/*.test.ts', 'bot/**/*.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
