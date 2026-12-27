// Copies the Stockfish WASM builds from node_modules into public/engine so Vite/nginx can serve them.
// The files are ~200 MB in total, so they are not committed (see .gitignore).
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve('stockfish/package.json'));
const pkg = require('stockfish/package.json');
const v = pkg.buildVersion;
const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'engine');

// Renamed to stable names; each .js finds its .wasm by swapping the extension.
const flavors = {
  full: `stockfish-${v}`, // strongest: big NNUE net, multi-threaded (needs cross-origin isolation)
  'full-single': `stockfish-${v}-single`, // big net, 1 thread, works without isolation
  lite: `stockfish-${v}-lite-single`, // small net, for weak devices
};

mkdirSync(outDir, { recursive: true });

const copyIfChanged = (from, to) => {
  if (existsSync(to) && statSync(to).size === statSync(from).size) return false;
  copyFileSync(from, to);
  return true;
};

let copied = 0;
for (const [flavor, base] of Object.entries(flavors)) {
  for (const ext of ['js', 'wasm']) {
    if (copyIfChanged(join(pkgDir, 'bin', `${base}.${ext}`), join(outDir, `${flavor}.${ext}`))) copied++;
  }
}
// GPL-3.0: ship the license next to the binaries.
copyIfChanged(join(pkgDir, 'Copying.txt'), join(outDir, 'COPYING.txt'));
writeFileSync(
  join(outDir, 'version.json'),
  JSON.stringify({ stockfish: pkg.version, source: 'https://github.com/nmrugg/stockfish.js' }, null, 2) + '\n',
);

console.log(`[engine] Stockfish ${pkg.version} ready in public/engine (${copied} file(s) updated)`);
