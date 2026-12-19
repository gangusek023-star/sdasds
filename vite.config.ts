import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * Cross-origin isolation is what makes SharedArrayBuffer available, and the
 * multi-threaded FFmpeg core cannot start without it. The production host must
 * send the same two headers; `public/_headers` covers Netlify and Cloudflare Pages.
 */
const crossOriginIsolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // Relative URLs work both on a web server and inside the Android app.
  base: './',
  define: { __ANDROID_APP__: JSON.stringify(mode === 'android') },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { headers: crossOriginIsolation },
  preview: { headers: crossOriginIsolation },
  worker: { format: 'es' },
  // FFmpeg spawns its own worker through import.meta.url, which pre-bundling breaks.
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg'] },
  build: {
    target: 'es2022',
    // FFmpeg builds further URLs from its worker's address, so it must stay a real file.
    assetsInlineLimit: (file) => (file.includes('ffmpeg-core') ? false : undefined),
    outDir: mode === 'android' ? 'dist-android' : 'dist',
    sourcemap: mode !== 'android',
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
}));
