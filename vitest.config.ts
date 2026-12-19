import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@core': path.resolve(__dirname, 'src/core'),
      '@input': path.resolve(__dirname, 'src/input'),
      '@world': path.resolve(__dirname, 'src/world'),
      '@entities': path.resolve(__dirname, 'src/entities'),
      '@audio': path.resolve(__dirname, 'src/audio'),
      '@ui': path.resolve(__dirname, 'src/ui'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
