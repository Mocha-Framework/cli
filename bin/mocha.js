#!/usr/bin/env node
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { spawnSync } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Try compiled output first (production)
try {
  const distIndex = join(__dirname, '..', 'dist', 'index.js');
  await import(distIndex);
} catch {
  // Dev mode: exec npx tsx
  const srcIndex = join(__dirname, '..', 'src', 'index.ts');
  const tsxPath = join(__dirname, '..', 'node_modules', '.bin', 'tsx');
  const result = spawnSync(tsxPath, [srcIndex, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env },
  });
  process.exit(result.status ?? 1);
}
