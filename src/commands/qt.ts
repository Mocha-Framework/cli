import { Command } from "commander";
import { installQt6, listInstalledQtVersions, useQtVersion, findQtDir, getQtVersion, isQt6Installed, getAvailableVersions } from "../installers/qt6.js";

export const qtCommand = new Command("qt")
  .description("manage Qt6 installations");

qtCommand
  .command("install [version]")
  .description("install Qt6 (platform-specific)")
  .action(async (version?: string) => {
    console.log("\n  🐻  mocha qt install\n  " + "─".repeat(40) + "\n");

    if (isQt6Installed()) {
      const dir = findQtDir();
      const ver = getQtVersion();
      console.log(`  ✅ Qt6 já instalado em: ${dir}${ver ? ` (v${ver})` : ""}`);
      console.log("  Use --force ou mocha qt use <version> para trocar de versão.\n");
      return;
    }

    console.log("  Instalando Qt6...\n");
    const ok = await installQt6();
    if (ok) {
      const dir = findQtDir();
      console.log(`\n  ✅ Qt6 instalado em: ${dir}`);
      console.log("  Execute 'mocha doctor' para verificar.\n");
    } else {
      console.log("\n  ❌ Falha ao instalar Qt6.\n");
    }
  });

qtCommand
  .command("list")
  .alias("ls")
  .description("list installed Qt6 versions")
  .action(async () => {
    console.log("\n  🐻  mocha qt list\n  " + "─".repeat(40) + "\n");

    const versions = await listInstalledQtVersions();
    if (versions.length === 0) {
      console.log("  Nenhuma instalação Qt6 encontrada.\n");
      return;
    }

    for (const v of versions) {
      const active = v.active ? " ← active" : "";
      console.log(`  ${v.version.padEnd(12)} ${v.dir || "(in PATH)"}${active}`);
    }
    console.log();
  });

qtCommand
  .command("use <version>")
  .description("set active Qt6 version")
  .action((version: string) => {
    console.log("\n  🐻  mocha qt use\n  " + "─".repeat(40) + "\n");

    const ok = useQtVersion(version);
    if (ok) {
      console.log(`  ✅ Qt6 ${version} ativado.\n`);
    } else {
      console.log(`  ❌ Versão ${version} não encontrada.\n`);
    }
  });

qtCommand
  .command("which")
  .description("show current Qt6 path")
  .action(() => {
    const dir = findQtDir();
    const ver = getQtVersion();

    if (dir) {
      console.log(`  ${dir}${ver ? ` (v${ver})` : ""}`);
    } else {
      console.log("  Qt6 não encontrado.");
    }
  });

qtCommand
  .command("available")
  .alias("avail")
  .description("list Qt6 versions available for installation")
  .action(async () => {
    console.log("\n  🐻  mocha qt available\n  " + "─".repeat(40) + "\n");

    const versions = await getAvailableVersions();
    for (const v of versions) {
      console.log(`  ${v}`);
    }
    console.log();
  });
