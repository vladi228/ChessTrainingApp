import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Multi-threaded Stockfish needs SharedArrayBuffer, which browsers only allow on
// cross-origin isolated pages. Production nginx sends the same headers.
const crossOriginIsolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  // The opening book (~750 kB, ~90 kB gzipped) is its own lazily loaded chunk.
  build: { chunkSizeWarningLimit: 800 },
  plugins: [react(), tailwindcss()],
  server: {
    headers: crossOriginIsolation,
    // The API runs separately in development (pnpm --filter @chess/api dev).
    proxy: { '/api': 'http://localhost:3000' },
  },
  preview: { headers: crossOriginIsolation },
});
