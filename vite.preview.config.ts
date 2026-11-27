import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** Single self-contained HTML preview of the app (no PWA / service worker). */
export default defineConfig({
  root: resolve(__dirname, 'preview'),
  plugins: [react(), viteSingleFile()],
  define: { 'import.meta.env.VITE_PREVIEW': JSON.stringify('1') },
  resolve: { alias: { '/src': resolve(__dirname, 'src') } },
  css: { postcss: __dirname },
  build: { outDir: resolve(__dirname, 'dist-preview'), emptyOutDir: true, target: 'es2020' },
});
