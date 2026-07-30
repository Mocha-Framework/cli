import { execSync } from 'node:child_process';
import { platform } from 'node:os';
import { existsSync } from 'node:fs';

function sh(cmd: string): string | null {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf-8', timeout: 30000 }).trim();
  } catch {
    return null;
  }
}

export function isMSVCInstalled(): boolean {
  if (platform() !== 'win32') return true;

  const cl = sh('where cl.exe 2>nul') || sh('cmd /c "where cl.exe" 2>&1');
  if (cl && !cl.includes('not found') && !cl.includes('could not be found')) {
    return true;
  }

  const possiblePaths = [
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\BuildTools\\VC\\Tools\\MSVC',
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\Community\\VC\\Tools\\MSVC',
    'C:\\Program Files\\Microsoft Visual Studio\\2022\\Professional\\VC\\Tools\\MSVC',
    'C:\\Program Files (x86)\\Microsoft Visual Studio\\2019\\BuildTools\\VC\\Tools\\MSVC',
    'C:\\Program Files (x86)\\Microsoft Visual Studio\\2019\\Community\\VC\\Tools\\MSVC',
  ];

  return possiblePaths.some(p => existsSync(p));
}

export function msvcVersion(): string | null {
  if (platform() !== 'win32') return null;
  const cl = sh('cl.exe 2>&1');
  const m = cl?.match(/(\d+\.\d+\.\d+)/);
  return m?.[1] ?? null;
}

export async function installMSVC(): Promise<boolean> {
  if (platform() !== 'win32') return true;
  if (isMSVCInstalled()) return true;

  try {
    console.log('  → Installing Visual Studio 2022 Build Tools...');
    const winget = sh('winget install Microsoft.VisualStudio.2022.BuildTools 2>&1');
    if (winget && (winget.includes('Success') || winget.includes('installed'))) {
      console.log('  → Installing C++ workload...');
      let vsInstaller = sh('where /r "C:\\Program Files (x86)\\Microsoft Visual Studio\\Installer" vs_installer.exe 2>nul');
      if (!vsInstaller) {
        vsInstaller = sh('where /r "C:\\Program Files\\Microsoft Visual Studio\\Installer" vs_installer.exe 2>nul');
      }
      if (vsInstaller) {
        execSync(
          `"${vsInstaller}" modify --installPath "C:\\Program Files\\Microsoft Visual Studio\\2022\\BuildTools" `
          + '--add Microsoft.VisualStudio.Workload.VCTools --includeRecommended --passive --wait',
          { stdio: 'inherit', timeout: 300000 }
        );
      }
      return isMSVCInstalled();
    }

    console.log('  → winget failed, downloading VS Build Tools...');
    execSync(
      'curl -fsSLo vs_BuildTools.exe https://aka.ms/vs/17/release/vs_BuildTools.exe '
      + '&& vs_BuildTools.exe --passive --wait '
      + '--add Microsoft.VisualStudio.Workload.VCTools '
      + '--includeRecommended',
      { stdio: 'inherit', timeout: 600000 }
    );
  } catch {
    return false;
  }

  return isMSVCInstalled();
}
