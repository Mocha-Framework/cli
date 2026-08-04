#!/usr/bin/env node

import { Command } from 'commander';
import { createCommand } from './commands/create.js';
import { run as runDev } from './commands/dev.js';
import { run as runDevWeb } from './commands/dev-web.js';
import { run as runBuild } from './commands/build.js';
import { run as runTypeGen } from './commands/type-gen.js';
import { run as runServe } from './commands/serve.js';
import { run as runInfo } from './commands/info.js';
import { run as runDoctor } from './commands/doctor.js';
import { run as runSetup } from './commands/setup.js';
import { qtCommand } from './commands/qt.js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let pkg: { version: string };
try {
  pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf-8'));
} catch {
  pkg = { version: '0.1.0' };
}

const program = new Command();

program
  .name('mocha')
  .description('Mocha-DS — scaffold, dev, build, and manage desktop apps')
  .version(pkg.version);

program.addCommand(createCommand);
program.addCommand(qtCommand);

program
  .command('dev [entry]')
  .option('--target <platform>', 'target platform: native (default), web, mobile, tv')
  .description('start dev server with HMR (hot module reload)')
  .action(async (entry: string, opts: { target?: string }) => {
    if (opts.target === 'web') {
      await runDevWeb([entry]);
    } else {
      await runDev([entry]);
    }
  });

program
  .command('build [entry]')
  .option('-o, --output <dir>', 'output directory', 'dist')
  .option('--minify', 'minify output', false)
  .option('--no-sourcemap', 'disable sourcemaps', false)
  .option('--format <fmt>', 'package format: deb, appimage, exe, dmg')
  .option('--name <name>', 'application name for packaging')
  .option('--app-version <ver>', 'application version for packaging', '0.1.0')
  .option('--icon <path>', 'application icon (png or svg) for packaging')
  .option('--target <platform>', 'target platform: native (default), web, mobile, tv')
  .description('build Mocha application (TS + QML)')
  .action(async (entry: string, opts: { output: string; minify: boolean; sourcemap: boolean; format?: string; name?: string; appVersion?: string; icon?: string; target?: string }) => {
    const args = [
      entry,
      '--output', opts.output,
      ...(opts.minify ? ['--minify'] : []),
      ...(opts.sourcemap ? [] : ['--no-sourcemap']),
      ...(opts.format ? ['--format', opts.format] : []),
      ...(opts.name ? ['--name', opts.name] : []),
      ...(opts.appVersion ? ['--app-version', opts.appVersion] : []),
      ...(opts.icon ? ['--icon', opts.icon] : []),
      ...(opts.target ? ['--target', opts.target] : []),
    ];
    await runBuild(args);
  });

program
  .command('type-gen [source]')
  .option('-o, --output <file>', 'output file')
  .description('generate TypeScript type definitions from QML')
  .action(async (source: string, opts: { output?: string }) => {
    await runTypeGen([source, ...(opts.output ? ['--output', opts.output] : [])]);
  });

program
  .command('serve')
  .option('-p, --port <port>', 'DevTools port (random if omitted)')
  .description('start DevTools inspector server')
  .action(async (opts: { port?: string }) => {
    const args: string[] = [];
    if (opts.port) args.push('--port', opts.port);
    await runServe(args);
  });

program
  .command('info')
  .description('show project information')
  .action(async () => {
    await runInfo([]);
  });

program
  .command('doctor')
  .description('check development environment')
  .action(async () => {
    await runDoctor([]);
  });

program
  .command('setup [category]')
  .description('install missing dependencies (qt, rust, cc, bridge, pack, or all)')
  .action(async (category: string) => {
    await runSetup(category ? [category] : []);
  });

program.parse(process.argv);
