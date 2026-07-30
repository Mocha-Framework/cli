import { execSync } from 'node:child_process';
import { platform } from 'node:os';

function sh(cmd: string): string | null {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf-8', timeout: 30000 }).trim();
  } catch {
    return null;
  }
}

export function isRustInstalled(): boolean {
  return sh('rustc -V') !== null;
}

export function rustVersion(): string | null {
  const v = sh('rustc -V');
  return v?.split(' ')[1] ?? null;
}

export async function installRust(): Promise<boolean> {
  if (isRustInstalled()) {
    return true;
  }

  const plat = platform();

  try {
    if (plat === 'win32') {
      console.log('  → Installing Rust via winget...');
      const result = sh('winget install Rustlang.Rustup 2>&1');
      if (result && (result.includes('Success') || result.includes('installed'))) {
        return true;
      }
      console.log('  → winget failed, downloading rustup-init.exe...');
      execSync(
        'curl -fsSLo rustup-init.exe https://win.rustup.rs/rustup-init.exe && .\\rustup-init.exe -y',
        { stdio: 'inherit', timeout: 120000 }
      );
    } else {
      console.log('  → Installing Rust via rustup...');
      execSync(
        'curl -fsSL https://sh.rustup.rs | sh -s -- -y',
        { stdio: 'inherit', timeout: 120000 }
      );
    }
  } catch {
    return false;
  }

  return isRustInstalled();
}
