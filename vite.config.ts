import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // The 3D view (Three.js) is one lazily loaded chunk of about 590 kB.
  build: { chunkSizeWarningLimit: 700 },
});
