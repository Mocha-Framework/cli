/**
 * mocha doctor — checks-only. Prints a table of environment statuses.
 * Use `mocha setup` to install missing dependencies.
 */
import { execSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { platform } from "node:os";
import { isRustInstalled } from "../installers/rust.js";
import { isMSVCInstalled } from "../installers/msvc.js";
import { findQtDir, getQtVersion } from "../installers/qt6.js";
import { detectDistro, qt6InstallCommand } from "../installers/distro.js";

const IS_WIN = platform() === "win32";
const IS_MAC = platform() === "darwin";

function sh(cmd: string): string | null {
  try {
    return execSync(cmd, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf-8", windowsHide: true }).trim();
  } catch {
    return null;
  }
}

function versionParse(raw: string) {
  const m = raw?.match(/(\d+)\.(\d+)\.(\d+)/) || raw?.match(/(\d+)\.(\d+)/);
  return m ? { major: parseInt(m[1]), minor: parseInt(m[2]), raw: m[0] } : null;
}

export interface DoctorResult {
  name: string;
  ok: boolean;
  version?: string;
  path?: string;
  hint?: string;
}

function detectNativeBinary(): string | null {
  const candidates = [
    join(process.cwd(), "node_modules", "@mocha-framework", "bridge-napi"),
    join(process.cwd(), "node_modules", "@mocha", "bridge-napi"),
  ];
  for (const base of candidates) {
    if (!existsSync(base)) continue;
    try {
      for (const f of readdirSync(base)) {
        if (f.startsWith("mocha-native") && f.endsWith(".node")) return join(base, f);
      }
    } catch { /* dir unreadable */ }
  }
  return null;
}

export function collectResults(): DoctorResult[] {
  const results: DoctorResult[] = [];

  // Node
  const nodeVer = process.version;
  const nodeParsed = versionParse(nodeVer);
  results.push({
    name: "Node.js",
    ok: !!nodeParsed && nodeParsed.major >= 18,
    version: nodeVer,
    hint: nodeParsed && nodeParsed.major < 18 ? "Install Node.js >= 18 from https://nodejs.org" : undefined,
  });

  // Rust
  const rustOk = isRustInstalled();
  const rustV = sh(IS_WIN ? "rustc -V 2>nul" : "rustc -V 2>/dev/null");
  results.push({
    name: "Rust",
    ok: rustOk,
    version: rustV?.split(" ")[1] || undefined,
    hint: !rustOk ? "Install from https://rustup.rs" : undefined,
  });

  // Platform-specific compiler toolchain
  if (IS_WIN) {
    const msvcOk = isMSVCInstalled();
    results.push({
      name: "MSVC Build Tools",
      ok: msvcOk,
      hint: !msvcOk ? "Install Visual Studio 2022 Build Tools with C++ workload" : undefined,
    });
  }

  if (IS_MAC) {
    const xc = sh("xcode-select -p 2>/dev/null");
    results.push({
      name: "Xcode CLI Tools",
      ok: !!xc && !xc.includes("error"),
      path: xc?.trim(),
      hint: !xc ? "Run: xcode-select --install" : undefined,
    });
  }

  // Qt6
  const qtDir = findQtDir();
  const qtVer = getQtVersion();
  results.push({
    name: "Qt6",
    ok: !!qtDir || !!qtVer,
    version: qtVer || (qtDir ? "(found)" : undefined),
    path: qtDir || undefined,
    hint: !qtDir && !qtVer ? installHint() : undefined,
  });

  // Native bridge module
  const nativeBinary = detectNativeBinary();
  results.push({
    name: "Native bridge (.node)",
    ok: !!nativeBinary,
    version: nativeBinary ? "(bundled)" : undefined,
    path: nativeBinary || undefined,
    hint: !nativeBinary
      ? "Run: npm install @mocha-framework/bridge-napi@alpha"
      : undefined,
  });

  // Packaging tools (Linux only)
  if (!IS_WIN && !IS_MAC) {
    const dpkgDeb = sh("which dpkg-deb 2>/dev/null") || sh("dpkg-deb --help 2>&1 | head -1");
    const haveZip = !!(sh("zip --version 2>/dev/null") || sh("7z --help 2>&1"));
    const linuxdeploy = sh("which linuxdeploy 2>/dev/null") || sh("which linuxdeploy-x86_64.AppImage 2>/dev/null");

    results.push({
      name: "Packaging: dpkg-deb",
      ok: !!dpkgDeb,
      path: dpkgDeb?.trim() || undefined,
      hint: !dpkgDeb ? "Install via: sudo apt install dpkg-dev" : undefined,
    });
    results.push({
      name: "Packaging: zip/7z",
      ok: haveZip,
      hint: !haveZip ? "For .exe packaging: sudo apt install zip p7zip-full" : undefined,
    });
    results.push({
      name: "Packaging: linuxdeploy",
      ok: !!linuxdeploy,
      path: linuxdeploy?.trim() || undefined,
      hint: !linuxdeploy ? "For AppImage: download linuxdeploy-x86_64.AppImage -> chmod +x -> put in PATH" : undefined,
    });
  }

  return results;
}

function installHint(): string {
  if (IS_WIN) return "Install via: mocha setup qt (uses aqtinstall)";
  if (IS_MAC) return "Install via: mocha setup qt  (or: brew install qt@6)";
  const { distro } = detectDistro();
  const cmd = qt6InstallCommand(distro);
  return cmd ? `Install via: mocha setup qt  (or: ${cmd})` : "Install Qt6 from https://doc.qt.io/qt-6/linux.html";
}

export async function run(args: string[]): Promise<void> {
  console.log("\n  Mocha Doctor\n  " + "-".repeat(40) + "\n");

  const results = collectResults();

  console.log("  Dependencies:\n");
  for (const r of results) {
    const icon = r.ok ? "[OK]" : "[!]";
    const detail = r.version ? ` v${r.version}` : r.path ? ` ${r.path}` : "";
    console.log(`  ${icon} ${r.name}${detail}`);
  }

  const failed = results.filter((r) => !r.ok);

  if (failed.length > 0) {
    console.log(`\n  Missing (${failed.length}):\n`);
    for (const r of failed) {
      console.log(`  ${r.name}`);
      if (r.hint) console.log(`    -> ${r.hint}`);
    }
    console.log(`\n  Run "mocha setup" to install missing dependencies.\n`);
  }

  console.log("  " + "-".repeat(40));
  if (failed.length === 0) {
    console.log("  All systems go! Run: npm run dev\n");
  }

  if (failed.length > 0) process.exitCode = 1;
}
