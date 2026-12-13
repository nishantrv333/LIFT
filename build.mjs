import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, statSync, readdirSync } from 'fs';
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
cpSync('public', 'dist', { recursive: true });
await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2020', outfile: 'dist/game.js', legalComments: 'none' });
for (const f of readdirSync('dist')) console.log(f.padEnd(14), (statSync('dist/' + f).size / 1024).toFixed(1), 'KB');
