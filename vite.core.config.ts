import { defineConfig } from 'vite';

/** Bundles the shared calculations for the private data repo's scripts. */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'data-repo/scripts',
    emptyOutDir: false,
    minify: false,
    lib: { entry: 'src/core/index.ts', formats: ['es'], fileName: () => 'core.mjs' },
  },
});
