/**
 * mocha setup — installs missing dependencies interactively.
 * Reads doctor results, offers auto-install where possible,
 * and prints clear platform-specific instructions for the rest.
 *
 * Usage: mocha setup [qt|rust|all]
 */
import { execSync } from "node:child_process";
import { platform } from "node:os";
import { existsSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { collectResults, type DoctorResult } from "./doctor.js";
import { installRust, isRustInstalled } from "../installers/rust.js";
import { installMSVC, isMSVCInstalled } from "../installers/msvc.js";
import { installQt6, findQtDir, getQtVersion, isQt6Installed } from "../installers/qt6.js";
import { detectDistro, qt6InstallCommand } from "../installers/distro.js";
import { getConfig } from "../installers/config.js";

const IS_WIN = platform() === "win32";
const IS_MAC = platform() === "darwin";
const IS_LINUX = platform() === "linux";

function sh(cmd: string): string | null {
  try {
    return execSync(cmd, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf-8", windowsHide: true }).trim();
  } catch {
    return null;
  }
}

function header(title: string): void {
  console.log(`\n  ${title}\n  ${"=".repeat(40)}`);
}

function step(msg: string): void {
  console.log(`  -> ${msg}`);
}

function success(msg: string): void {
  console.log(`  [OK] ${msg}`);
}

function warn(msg: string): void {
  console.log(`  [!!] ${msg}`);
}

// ---------------------------------------------------------------------------
// Per-category setup runners
// ---------------------------------------------------------------------------

async function setupNode(): Promise<boolean> {
  const ver = process.version;
  const m = ver.match(/v(\d+)\./);
  if (m && parseInt(m[1]) >= 18) { success("Node.js already installed"); return true; }
  warn("Node.js >= 18 required.");
  console.log("  Install from: https://nodejs.org");
  if (IS_LINUX) {
    const { pkgManager } = detectDistro();
    if (pkgManager === "apt") console.log("  Or: curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs");
  }
  if (IS_MAC) console.log("  Or: brew install node@22");
  return false;
}

async function setupRust(): Promise<boolean> {
  if (isRustInstalled()) { success("Rust already installed"); return true; }
  step("Installing Rust...");
  const ok = await installRust();
  if (ok) { success("Rust installed (restart your shell)"); return true; }
  warn("Could not auto-install Rust.");
  if (IS_LINUX) console.log("  Run: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh");
  if (IS_MAC) console.log("  Run: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh");
  if (IS_WIN) console.log("  Download: https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe");
  return false;
}

async function setupCompiler(): Promise<boolean> {
  if (IS_WIN) {
    if (isMSVCInstalled()) { success("MSVC Build Tools already installed"); return true; }
    step("Installing MSVC Build Tools...");
    const ok = await installMSVC();
    if (ok) { success("MSVC installed"); return true; }
    warn("Could not auto-install MSVC.");
    console.log("  Download Visual Studio 2022 Build Tools from:");
    console.log("  https://visualstudio.microsoft.com/downloads/#build-tools-for-visual-studio-2022");
    console.log("  Select workload: 'Desktop development with C++'");
    return false;
  }
  if (IS_MAC) {
    const xc = sh("xcode-select -p 2>/dev/null");
    if (xc && !xc.includes("error")) { success("Xcode CLI Tools already installed"); return true; }
    console.log("  Run: xcode-select --install");
    return false;
  }
  success("No compiler toolchain needed on Linux (uses system GCC/clang)");
  return true;
}

async function setupQt6(): Promise<boolean> {
  if (isQt6Installed()) {
    const dir = findQtDir();
    const ver = getQtVersion();
    success(`Qt6 already installed${ver ? " v" + ver : ""}${dir ? " at " + dir : ""}`);
    return true;
  }

  step("Installing Qt6...");

  if (IS_WIN) return await setupQt6Win();
  if (IS_MAC) return await setupQt6Mac();
  if (IS_LINUX) return await setupQt6Linux();
  return false;
}

async function setupQt6Win(): Promise<boolean> {
  const pip = sh("pip --version 2>&1") || sh("pip3 --version 2>&1");
  if (!pip) {
    warn("Python/pip not found. Install from https://python.org, then re-run `mocha setup qt`.");
    return false;
  }
  const hasAqt = sh("aqt --version 2>&1");
  if (!hasAqt) {
    step("Installing aqtinstall (Qt installer)...");
    execSync("pip install aqtinstall", { stdio: "inherit" });
  }
  const ver = "6.8.2";
  step(`Downloading Qt ${ver} (this may take a while)...`);
  execSync(`aqt install-qt --outputdir C:\\Qt windows desktop ${ver} win64_msvc2022_64`, { stdio: "inherit", timeout: 600000 });

  const qtDir = `C:\\Qt\\${ver}\\msvc2022_64`;
  if (existsSync(join(qtDir, "bin", "moc.exe"))) {
    success(`Qt6 ${ver} installed at ${qtDir}`);
    return true;
  }
  warn("Qt6 installation failed. Check aqtinstall output above.");
  return false;
}

async function setupQt6Mac(): Promise<boolean> {
  const brew = sh("brew --version 2>&1");
  if (!brew) {
    warn("Homebrew not found. Install from https://brew.sh, then re-run `mocha setup qt`.");
    return false;
  }
  step("Installing Qt6 via Homebrew...");
  execSync("brew install qt@6", { stdio: "inherit", timeout: 600000 });
  const qtDir = "/opt/homebrew/opt/qt@6";
  if (existsSync(join(qtDir, "bin", "moc"))) {
    success("Qt6 installed via Homebrew");
    return true;
  }
  warn("Homebrew install completed but moc not found. Check brew output.");
  return false;
}

async function setupQt6Linux(): Promise<boolean> {
  const { distro, pkgManager } = detectDistro();
  const cmd = qt6InstallCommand(distro);

  if (cmd) {
    step(`Installing Qt6 via ${pkgManager}...`);
    console.log(`  Running: ${cmd}`);
    execSync(cmd, { stdio: "inherit", timeout: 300000 });
    const dir = findQtDir();
    if (dir) { success(`Qt6 installed at ${dir}`); return true; }
  }

  warn("Could not auto-install Qt6 on this distro.");
  if (pkgManager === "apt") console.log("  Manual: sudo apt install -y qt6-base-dev qt6-base-dev-tools qt6-declarative-dev");
  if (pkgManager === "dnf") console.log("  Manual: sudo dnf install -y qt6-qtbase-devel qt6-qtdeclarative-devel");
  if (pkgManager === "pacman") console.log("  Manual: sudo pacman -S --noconfirm qt6-base");
  if (!pkgManager) console.log("  Download from: https://doc.qt.io/qt-6/get-and-install-qt.html");
  return false;
}

function setupNativeBridge(): boolean {
  const candidates = [
    join(process.cwd(), "node_modules", "@mocha-framework", "bridge-napi"),
    join(process.cwd(), "node_modules", "@mocha", "bridge-napi"),
  ];

  // First check if the .node binary already exists (shipped pre-compiled on Linux)
  for (const base of candidates) {
    if (!existsSync(base)) continue;
    try {
      for (const f of readdirSync(base)) {
        if (f.startsWith("mocha-native") && f.endsWith(".node")) {
          success(`Native bridge found: @mocha-framework/bridge-napi/${f}`);
          return true;
        }
      }
    } catch { /* dir unreadable */ }
  }

  // .node not found — attempt to build it automatically
  const bridgeDir = candidates.find(d => existsSync(d));
  if (bridgeDir && isRustInstalled() && isQt6Installed()) {
    step("Building native bridge (napi build)...");
    try {
      execSync("npx napi build --platform --release", { cwd: bridgeDir, stdio: "inherit", timeout: 600000 });
      success("Native bridge built successfully");
      return true;
    } catch {
      warn("Build failed. See output above. Falling back to manual instructions.");
    }
  }

  // Manual instructions per platform
  console.log("");
  if (IS_LINUX) {
    console.log("  Pre-compiled for Linux is shipped in the npm package.");
    console.log("  If you see this, run: npm install @mocha-framework/bridge-napi@alpha");
    console.log("");
    console.log("  To compile from source:");
    console.log("    cd node_modules/@mocha-framework/bridge-napi");
    console.log("    npx napi build --platform --release");
  }
  if (IS_MAC) {
    console.log("  macOS .node not yet pre-compiled. Build from source:");
    console.log("    brew install qt@6");
    console.log("    export Qt6_DIR=/opt/homebrew/opt/qt@6");
    console.log("    cd node_modules/@mocha-framework/bridge-napi");
    console.log("    npx napi build --platform --release");
  }
  if (IS_WIN) {
    console.log("  Windows .node not yet pre-compiled. Build from source:");
    console.log("    mocha setup qt");
    console.log("    $env:QT6_DIR = \"C:\\Qt\\6.8.2\\msvc2022_64\"");
    console.log("    cd node_modules\\@mocha-framework\\bridge-napi");
    console.log("    npx napi build --platform --release");
  }
  return false;
}

function setupPackaging(): boolean {
  if (!IS_LINUX) { success("Packaging tools not needed on this platform"); return true; }

  const { pkgManager } = detectDistro();
  console.log("  Linux packaging tools:");
  console.log("");
  if (pkgManager === "apt") {
    console.log("    sudo apt install -y dpkg-dev zip p7zip-full");
  } else if (pkgManager === "dnf") {
    console.log("    sudo dnf install -y dpkg-dev zip p7zip-full");
  } else if (pkgManager === "pacman") {
    console.log("    sudo pacman -S --noconfirm dpkg zip p7zip");
  }
  console.log("");
  console.log("  For AppImage:");
  console.log("    wget https://github.com/linuxdeploy/linuxdeploy/releases/download/continuous/linuxdeploy-x86_64.AppImage");
  console.log("    chmod +x linuxdeploy-x86_64.AppImage");
  console.log("    sudo mv linuxdeploy-x86_64.AppImage /usr/local/bin/linuxdeploy");
  return true;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const CATEGORY_MAP: Record<string, { label: string; run: () => boolean | Promise<boolean>; resultName: string }> = {
  node:   { label: "Node.js",        run: setupNode,          resultName: "Node.js" },
  rust:   { label: "Rust",           run: setupRust,          resultName: "Rust" },
  cc:     { label: "C/C++ Compiler", run: setupCompiler,      resultName: "MSVC Build Tools" },
  qt:     { label: "Qt6",            run: setupQt6,           resultName: "Qt6" },
  bridge: { label: "Native Bridge",  run: setupNativeBridge,  resultName: "Native bridge (.node)" },
  pack:   { label: "Packaging Tools",run: setupPackaging,     resultName: "Packaging: dpkg-deb" },
};

export async function run(args: string[]): Promise<void> {
  console.log("\n  Mocha Setup\n  " + "=".repeat(40));

  const target = args[0] || "all";

  if (target !== "all") {
    const cat = CATEGORY_MAP[target];
    if (!cat) {
      console.log(`\n  Unknown category: "${target}"`);
      console.log("  Available: " + Object.keys(CATEGORY_MAP).join(", ") + "\n");
      return;
    }
    header(cat.label);
    await cat.run();
    finish();
    return;
  }

  // target === "all": only run categories that need setup
  const results = collectResults();
  const failedNames = new Set(results.filter(r => !r.ok).map(r => r.name));
  const categoriesToRun = Object.entries(CATEGORY_MAP).filter(([_, cat]) =>
    failedNames.has(cat.resultName)
  );

  if (categoriesToRun.length === 0) {
    console.log("\n  All dependencies satisfied. Nothing to do.\n");
    return;
  }

  header(`Found ${categoriesToRun.length} thing(s) to set up`);
  for (const [_, cat] of categoriesToRun) console.log(`  - ${cat.resultName}`);

  for (const [_, cat] of categoriesToRun) {
    header(cat.label);
    await cat.run();
  }

  finish();
}

function finish(): void {
  const qt6Dir = findQtDir() || getConfig("qt6Dir");
  if (qt6Dir && !process.env.QT6_DIR) {
    try {
      writeFileSync(join(process.cwd(), ".env"), `QT6_DIR=${qt6Dir}\n`, "utf-8");
      step("QT6_DIR written to .env");
    } catch { /* readonly fs */ }
  }
  console.log("\n  " + "=".repeat(40));
  console.log("  Setup complete.");
  console.log("  Run 'mocha doctor' to verify.\n");
}
