// Bundles the engine server into dist/server.js. It has no runtime dependencies: everything,
// @chess/shared included, is in the bundle; the image only adds Node and the Stockfish binary.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/server.ts'],
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  logLevel: 'info',
});
