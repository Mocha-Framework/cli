import { execSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { platform } from 'node:os';
import { readConfig, writeConfig, setConfig, getConfig } from './config.js';
import { detectDistro, qt6InstallCommand, type Distro } from './distro.js';

interface QtVersion {
  version: string;
  dir: string;
  active: boolean;
}

function sh(cmd: string): string | null {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf-8', timeout: 10000 }).trim();
  } catch {
    return null;
  }
}

export function findQtDir(): string | null {
  const fromEnv = process.env.QT6_DIR;
  if (fromEnv && existsSync(join(fromEnv, 'bin', platform() === 'win32' ? 'moc.exe' : 'moc'))) {
    return fromEnv;
  }

  const fromConfig = getConfig('qt6Dir');
  if (fromConfig && existsSync(join(fromConfig, 'bin', platform() === 'win32' ? 'moc.exe' : 'moc'))) {
    return fromConfig;
  }

  const qmake = sh('qmake6 --version 2>/dev/null') || sh('qmake --version 2>/dev/null');
  if (qmake) {
    const prefix = sh('qmake6 -query QT_INSTALL_PREFIX 2>/dev/null') || sh('qmake -query QT_INSTALL_PREFIX 2>/dev/null');
    if (prefix && existsSync(join(prefix, 'bin', platform() === 'win32' ? 'moc.exe' : 'moc'))) {
      return prefix;
    }
  }

  const plat = platform();

  if (plat === 'win32') {
    const root = 'C:\\Qt';
    if (existsSync(root)) {
      for (const ver of readdirSync(root).sort().reverse()) {
        for (const target of ['msvc2022_64', 'msvc2019_64', 'mingw_64']) {
          const p = join(root, ver, target);
          if (existsSync(join(p, 'bin', 'moc.exe'))) return p;
        }
      }
    }
  }

  if (plat === 'darwin') {
    for (const p of ['/opt/homebrew/opt/qt@6', '/usr/local/opt/qt@6']) {
      if (existsSync(join(p, 'bin', 'moc'))) return p;
    }
  }

  if (plat === 'linux') {
    for (const p of ['/usr/lib/x86_64-linux-gnu/qt6', '/usr/lib/aarch64-linux-gnu/qt6', '/usr/lib/qt6', '/usr']) {
      if (existsSync(join(p, 'bin', 'moc')) || existsSync(join(p, 'libexec', 'moc'))) return p;
    }
  }

  return null;
}

export function getQtVersion(): string | null {
  const qmake = sh('qmake6 --version 2>/dev/null') || sh('qmake --version 2>/dev/null');
  const m = qmake?.match(/Qt version (\d+\.\d+\.\d+)/);
  return m?.[1] ?? null;
}

export function isQt6Installed(): boolean {
  return findQtDir() !== null;
}

export async function installQt6(): Promise<boolean> {
  if (isQt6Installed()) return true;

  const plat = platform();

  try {
    if (plat === 'win32') {
      return await installQt6Win();
    }
    if (plat === 'darwin') {
      return await installQt6Mac();
    }
    if (plat === 'linux') {
      return await installQt6Linux();
    }
    return false;
  } catch {
    return false;
  }
}

async function installQt6Win(): Promise<boolean> {
  console.log('  → Installing Qt6 on Windows via aqtinstall...');

  const pip = sh('pip --version 2>&1') || sh('pip3 --version 2>&1');
  if (!pip) {
    console.log('  → Python/pip not found. Install Python from https://python.org');
    return false;
  }

  const hasAqt = sh('aqt --version 2>&1');
  if (!hasAqt) {
    console.log('  → Installing aqtinstall...');
    sh('pip install aqtinstall 2>&1');
  }

  const defaultVersion = '6.8.2';
  const result = execSync(
    `aqt install-qt --outputdir C:\\Qt windows desktop ${defaultVersion} win64_msvc2022_64`,
    { stdio: 'inherit', timeout: 600000 }
  );

  const qtDir = `C:\\Qt\\${defaultVersion}\\msvc2022_64`;
  if (existsSync(join(qtDir, 'bin', 'moc.exe'))) {
    setConfig('qt6Dir', qtDir);
    setConfig('qt6Version', defaultVersion);
    return true;
  }

  return false;
}

async function installQt6Mac(): Promise<boolean> {
  console.log('  → Installing Qt6 on macOS via Homebrew...');

  const hasBrew = sh('brew --version 2>&1');
  if (!hasBrew) {
    console.log('  → Homebrew not found. Install from https://brew.sh');
    return false;
  }

  execSync('brew install qt@6', { stdio: 'inherit', timeout: 600000 });

  const qtDir = '/opt/homebrew/opt/qt@6';
  if (existsSync(join(qtDir, 'bin', 'moc'))) {
    setConfig('qt6Dir', qtDir);
    setConfig('qt6Version', getQtVersion() ?? '6');
    return true;
  }

  return false;
}

async function installQt6Linux(): Promise<boolean> {
  const { distro, pkgManager } = detectDistro();

  if (!pkgManager || distro === 'unknown') {
    console.log('  → Unsupported Linux distro. Install Qt6 manually:\n    https://doc.qt.io/qt-6/linux.html');
    return false;
  }

  const cmd = qt6InstallCommand(distro);
  if (!cmd) {
    return false;
  }

  console.log(`  → Installing Qt6 via ${pkgManager}...`);
  execSync(cmd, { stdio: 'inherit', timeout: 300000 });

  const qtDir = findQtDir();
  if (qtDir) {
    setConfig('qt6Dir', qtDir);
    setConfig('qt6Version', getQtVersion() ?? '6');
    return true;
  }

  return false;
}

export async function listInstalledQtVersions(): Promise<QtVersion[]> {
  const versions: QtVersion[] = [];
  const activeDir = findQtDir();

  const plat = platform();
  if (plat === 'win32') {
    const root = 'C:\\Qt';
    if (existsSync(root)) {
      for (const ver of readdirSync(root).sort().reverse()) {
        for (const target of ['msvc2022_64', 'msvc2019_64', 'mingw_64']) {
          const dir = join(root, ver, target);
          if (existsSync(join(dir, 'bin', 'moc.exe'))) {
            versions.push({
              version: ver,
              dir,
              active: activeDir === dir,
            });
          }
        }
      }
    }
  }

  if (plat === 'darwin') {
    for (const p of ['/opt/homebrew/opt/qt@6', '/usr/local/opt/qt@6']) {
      if (existsSync(join(p, 'bin', 'moc'))) {
        const ver = sh(`${join(p, 'bin', 'qmake')} -query QT_VERSION 2>/dev/null`)
          ?? sh(`${join(p, 'bin', 'qmake6')} -query QT_VERSION 2>/dev/null`) ?? '6';
        versions.push({ version: ver, dir: p, active: activeDir === p });
      }
    }
  }

  if (plat === 'linux') {
    const qtDir = activeDir || findQtDir();
    if (qtDir) {
      const ver = getQtVersion() ?? '6';
      if (!versions.some(v => v.dir === qtDir)) {
        versions.push({ version: ver, dir: qtDir, active: true });
      }
    } else {
      const moc = sh('which moc-qt6 2>/dev/null') || sh('which moc 2>/dev/null');
      if (moc) {
        versions.push({ version: getQtVersion() ?? '6', dir: '', active: false });
      }
    }
  }

  return versions;
}

export function useQtVersion(version: string): boolean {
  const root = 'C:\\Qt';
  if (existsSync(root)) {
    for (const target of ['msvc2022_64', 'msvc2019_64', 'mingw_64']) {
      const dir = join(root, version, target);
      if (existsSync(join(dir, 'bin', 'moc.exe'))) {
        setConfig('qt6Dir', dir);
        setConfig('qt6Version', version);
        return true;
      }
    }
  }

  if (platform() === 'darwin') {
    const dir = `/opt/homebrew/opt/qt@${version}`;
    if (existsSync(join(dir, 'bin', 'moc'))) {
      setConfig('qt6Dir', dir);
      setConfig('qt6Version', version);
      return true;
    }
  }

  return false;
}

export async function getAvailableVersions(): Promise<string[]> {
  try {
    const plat = platform();
    if (plat === 'win32') {
      const aqt = sh('aqt list-qt windows desktop 2>&1');
      if (aqt) {
        return aqt.split('\n')
          .map(l => l.trim())
          .filter(l => /^\d+\.\d+\.\d+$/.test(l))
          .sort()
          .reverse();
      }
    }
  } catch {
  }
  return ['6.8.2', '6.8.1', '6.8.0', '6.7.3', '6.7.2'];
}
