import { defineConfig } from 'vite';

// Relative base, so the built site works on GitHub Pages under /freelunch/ and from any folder.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', target: 'es2022', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { fs: { allow: ['..'] } },
});
