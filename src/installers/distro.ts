import { readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

export type Distro = 'debian' | 'fedora' | 'arch' | 'unknown';
export type PkgManager = 'apt' | 'dnf' | 'pacman' | null;

function sh(cmd: string): string | null {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf-8', timeout: 5000 }).trim();
  } catch {
    return null;
  }
}

export interface DistroInfo {
  distro: Distro;
  pkgManager: PkgManager;
  id: string;
  idLike: string;
}

export function detectDistro(): DistroInfo {
  let id = '';
  let idLike = '';

  if (existsSync('/etc/os-release')) {
    const content = readFileSync('/etc/os-release', 'utf-8');
    for (const line of content.split('\n')) {
      if (line.startsWith('ID=')) id = line.slice(3).replace(/"/g, '').trim();
      if (line.startsWith('ID_LIKE=')) idLike = line.slice(8).replace(/"/g, '').trim();
    }
  }

  const combined = [id, ...idLike.split(/\s+/)].filter(Boolean);

  if (combined.some(x => ['debian', 'ubuntu', 'pop', 'mint', 'kali', 'zorin'].includes(x))) {
    return { distro: 'debian', pkgManager: 'apt', id, idLike };
  }
  if (combined.some(x => ['fedora', 'rhel', 'centos', 'rocky', 'almalinux'].includes(x))) {
    return { distro: 'fedora', pkgManager: 'dnf', id, idLike };
  }
  if (combined.some(x => ['arch', 'manjaro', 'endeavouros', 'arcolinux'].includes(x))) {
    return { distro: 'arch', pkgManager: 'pacman', id, idLike };
  }

  const pkgManager = sh('which apt 2>/dev/null') ? 'apt'
    : sh('which dnf 2>/dev/null') ? 'dnf'
    : sh('which pacman 2>/dev/null') ? 'pacman'
    : null;

  if (pkgManager === 'apt') return { distro: 'debian', pkgManager, id, idLike };
  if (pkgManager === 'dnf') return { distro: 'fedora', pkgManager, id, idLike };
  if (pkgManager === 'pacman') return { distro: 'arch', pkgManager, id, idLike };

  return { distro: 'unknown', pkgManager: null, id, idLike };
}

export function qt6Packages(distro: Distro): string[] {
  switch (distro) {
    case 'debian':
      return ['qt6-base-dev', 'qt6-base-dev-tools'];
    case 'fedora':
      return ['qt6-qtbase-devel', 'qt6-qtdeclarative-devel'];
    case 'arch':
      return ['qt6-base'];
    default:
      return [];
  }
}

export function qt6InstallCommand(distro: Distro): string | null {
  const pkgs = qt6Packages(distro);
  if (!pkgs.length) return null;

  switch (distro) {
    case 'debian':
      return `sudo apt install -y ${pkgs.join(' ')}`;
    case 'fedora':
      return `sudo dnf install -y ${pkgs.join(' ')}`;
    case 'arch':
      return `sudo pacman -S --noconfirm ${pkgs.join(' ')}`;
    default:
      return null;
  }
}
