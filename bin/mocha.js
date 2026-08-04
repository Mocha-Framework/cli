#!/usr/bin/env node
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { spawnSync } from 'child_process';
import { existsSync } from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Try compiled output first (production)
const distIndex = join(__dirname, '..', 'dist', 'index.js');
if (existsSync(distIndex)) {
  await import(distIndex);
} else {
  // Dev mode: find tsx via workspace root or local node_modules
  const tsxPaths = [
    join(__dirname, '..', 'node_modules', '.bin', 'tsx'),
    join(__dirname, '..', '..', 'node_modules', '.bin', 'tsx'),
    '/usr/bin/env',
  ];
  const tsxPath = tsxPaths.find(p => p === '/usr/bin/env' || existsSync(p)) || 'tsx';
  const srcIndex = join(__dirname, '..', 'src', 'index.ts');
  const args = tsxPath === '/usr/bin/env'
    ? ['-S', `npx tsx ${srcIndex} ${process.argv.slice(2).join(' ')}`]
    : [srcIndex, ...process.argv.slice(2)];
  const result = spawnSync(tsxPath, args, { stdio: 'inherit', env: { ...process.env } });
  process.exit(result.status ?? 1);
}
