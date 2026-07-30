import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, platform } from 'node:os';

export interface MochaConfig {
  qt6Dir?: string;
  qt6Version?: string;
  rustDir?: string;
  msvc?: {
    version?: string;
    vcvars?: string;
  };
}

const CONFIG_DIR = join(homedir(), '.mocha');
const CONFIG_PATH = join(CONFIG_DIR, 'config.json');

function ensureDir(): void {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

export function readConfig(): MochaConfig {
  try {
    if (existsSync(CONFIG_PATH)) {
      return JSON.parse(readFileSync(CONFIG_PATH, 'utf-8'));
    }
  } catch {
  }
  return {};
}

export function writeConfig(config: MochaConfig): void {
  ensureDir();
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf-8');
}

export function getConfig<K extends keyof MochaConfig>(key: K): MochaConfig[K] | undefined {
  return readConfig()[key];
}

export function setConfig<K extends keyof MochaConfig>(key: K, value: MochaConfig[K]): void {
  const config = readConfig();
  config[key] = value;
  writeConfig(config);
}

export function getQt6Dir(): string | undefined {
  const fromEnv = process.env.QT6_DIR;
  if (fromEnv) return fromEnv;
  const fromConfig = getConfig('qt6Dir');
  return fromConfig;
}

export function configDir(): string {
  return CONFIG_DIR;
}
