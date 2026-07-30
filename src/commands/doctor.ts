import { execSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { platform } from "node:os";
import { installRust, isRustInstalled } from "../installers/rust.js";
import { installMSVC, isMSVCInstalled } from "../installers/msvc.js";
import { installQt6, isQt6Installed, findQtDir, getQtVersion } from "../installers/qt6.js";
import { detectDistro, qt6InstallCommand } from "../installers/distro.js";
import { getConfig } from "../installers/config.js";

interface DoctorResult {
  name: string;
  ok: boolean;
  version?: string;
  path?: string;
  hint?: string;
}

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

export async function run(args: string[]): Promise<void> {
  const fix = args.includes("--fix") || args.includes("-f");

  console.log("\n  🐻  Mocha Doctor\n  " + "─".repeat(40) + "\n");

  const results: DoctorResult[] = [];

  const nodeVer = process.version;
  const nodeParsed = versionParse(nodeVer);
  results.push({
    name: "Node.js",
    ok: !!nodeParsed && nodeParsed.major >= 18,
    version: nodeVer,
    hint: nodeParsed && nodeParsed.major < 18 ? "Install Node.js 18+ from https://nodejs.org" : undefined,
  });

  const rustOk = isRustInstalled();
  const rustV = sh(IS_WIN ? "rustc -V 2>nul" : "rustc -V 2>/dev/null");
  results.push({
    name: "Rust",
    ok: rustOk,
    version: rustV?.split(" ")[1] || undefined,
    hint: !rustOk ? "Install from https://rustup.rs" : undefined,
  });

  const nativeBinary = (() => {
    const base = join(process.cwd(), "node_modules", "@mocha", "bridge-napi");
    if (!existsSync(base)) return null;
    try {
      for (const f of readdirSync(base)) {
        if (f.startsWith("mocha-native") && f.endsWith(".node")) return join(base, f);
      }
    } catch {
      return null;
    }
    return null;
  })();

  if (IS_WIN) {
    const msvcOk = isMSVCInstalled();
    results.push({
      name: "MSVC Build Tools",
      ok: msvcOk,
      hint: !msvcOk ? "Install Visual Studio 2022 Build Tools with C++ workload." : undefined,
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

  const qtDir = findQtDir();
  const qtVer = getQtVersion();
  results.push({
    name: "Qt6",
    ok: !!qtDir || !!qtVer,
    version: qtVer || (qtDir ? "(found)" : undefined),
    path: qtDir || undefined,
    hint: !qtDir && !qtVer ? installHint() : undefined,
  });

  results.push({
    name: "Native module (@mocha/bridge-napi)",
    ok: !!nativeBinary,
    path: nativeBinary || undefined,
    hint: !nativeBinary ? "Run: npm run build (in node_modules/@mocha/bridge-napi)" : undefined,
  });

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
    hint: !haveZip ? "For .exe packaging: sudo apt install zip (or p7zip-full for 7z)" : undefined,
  });

  results.push({
    name: "Packaging: linuxdeploy",
    ok: !!linuxdeploy,
    path: linuxdeploy?.trim() || undefined,
    hint: !linuxdeploy
      ? "For .AppImage: download linuxdeploy-x86_64.AppImage → chmod +x → put in PATH"
      : undefined,
  });

  console.log("  Dependencies:\n");
  for (const r of results) {
    const icon = r.ok ? "✅" : "❌";
    const line = `  ${icon} ${r.name}`;
    console.log(line.padEnd(30) + (r.version ? ` v${r.version}` : r.path ? ` ${r.path}` : ""));
  }

  const allOk = results.every((r) => r.ok);
  const failed = results.filter((r) => !r.ok);

  if (!allOk) {
    console.log(`\n  Missing (${failed.length}):\n`);
    for (const r of failed) {
      console.log(`  ${r.name}`);
      if (r.hint) console.log(`    → ${r.hint}`);
    }
  }

  if (fix && failed.length > 0) {
    console.log("\n  " + "─".repeat(40));
    console.log("  🔧 Auto-fixing...\n");
    await autoFix(failed.map(r => r.name));
  }

  console.log("\n  " + "─".repeat(40));
  if (allOk) {
    console.log("  ✅ All systems go! Run: npm run dev\n");
  } else if (!fix) {
    console.log("  ⚠️  Fix issues above, or run: mocha doctor --fix\n");
  }

  if (failed.length > 0 && !fix) process.exitCode = 1;
}

function installHint(): string {
  if (IS_WIN) return "Install via: mocha qt install (uses aqtinstall)";
  if (IS_MAC) return "Install via: brew install qt@6";
  const { distro } = detectDistro();
  const cmd = qt6InstallCommand(distro);
  return cmd ? `Run: ${cmd}` : "Install Qt6 from https://doc.qt.io/qt-6/linux.html";
}

async function autoFix(failedNames: string[]): Promise<void> {
  for (const name of failedNames) {
    switch (name) {
      case "Rust": {
        console.log("  📦 Installing Rust...");
        const ok = await installRust();
        console.log(ok ? "    ✅ Rust installed" : "    ❌ Failed to install Rust");
        break;
      }
      case "MSVC Build Tools": {
        console.log("  📦 Installing MSVC Build Tools...");
        const ok = await installMSVC();
        console.log(ok ? "    ✅ MSVC installed" : "    ❌ Failed to install MSVC");
        break;
      }
      case "Qt6": {
        console.log("  📦 Installing Qt6...");
        const ok = await installQt6();
        console.log(ok ? "    ✅ Qt6 installed" : "    ❌ Failed to install Qt6");
        break;
      }
    }
  }

  const qt6Dir = findQtDir() || getConfig("qt6Dir");
  if (qt6Dir && !process.env.QT6_DIR) {
    const envPath = join(process.cwd(), ".env");
    const envContent = `QT6_DIR=${qt6Dir}\n`;
    try {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(envPath, envContent, "utf-8");
      console.log(`  📝 QT6_DIR written to .env`);
    } catch {
      console.log(`  ℹ️  Set QT6_DIR=${qt6Dir} in your environment`);
    }
  }
}
