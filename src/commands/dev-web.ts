import { Logger } from "@mocha-framework/core";
import * as fs from "node:fs";
import * as path from "node:path";
import { spawn, execSync } from "node:child_process";

const logger = new Logger("dev-web");

const KILL_SIGNAL = "SIGTERM";

let isFirstRun = true;

export async function run(args: string[]): Promise<void> {
  const entry = args[0] || findEntry();

  if (!entry) {
    logger.error("No entry file found. Create src/App.qml.ts or specify one.");
    process.exit(1);
  }

  const entryPath = path.resolve(process.cwd(), entry);
  if (!fs.existsSync(entryPath)) {
    logger.error(`Entry file not found: ${entryPath}`);
    process.exit(1);
  }

  const projectRoot = path.resolve(process.cwd());
  const dotMocha = path.join(projectRoot, ".mocha", "web");

  logger.info(`Starting web dev server...`);
  logger.info(`Entry: ${entry}`);
  logger.info(`Project: ${projectRoot}`);

  // 1. Ensure Angular project scaffolding exists (first run only)
  await ensureAngularProject(dotMocha, projectRoot);

  // 2. Run initial codegen
  await runCodegen(projectRoot, dotMocha);
  isFirstRun = false;

  // 3. Start Angular dev server
  const ngServe = await startNgServe(dotMocha);

  // 4. Watch .qml.ts files and do incremental codegen on change
  const watcher = await startQmlWatcher(projectRoot, dotMocha);

  // 5. Cleanup on exit
  process.on("SIGINT", () => {
    logger.info("Shutting down...");
    ngServe.kill(KILL_SIGNAL);
    watcher.close();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    ngServe.kill(KILL_SIGNAL);
    watcher.close();
    process.exit(0);
  });

  return new Promise(() => {});
}

/**
 * Creates the Angular project scaffolding in `.mocha/web/` if it doesn't
 * already exist. Runs once.
 */
async function ensureAngularProject(
  dotMocha: string,
  projectRoot: string,
): Promise<void> {
  const angularJson = path.join(dotMocha, "angular.json");
  if (fs.existsSync(angularJson)) {
    logger.info("Angular project already exists — skipping scaffold.");
    return;
  }

  fs.mkdirSync(dotMocha, { recursive: true });
  const srcDir = path.join(dotMocha, "src");
  const appDir = path.join(srcDir, "app");
  fs.mkdirSync(appDir, { recursive: true });

  // Find qml-ng path for dependency
  const mochaRoot = findMochaRoot(projectRoot);
  const qmlNgDep = mochaRoot
    ? `file:${path.relative(dotMocha, path.join(mochaRoot, "qml-ng"))}`
    : "@mocha-framework/qml-ng";

  const name = path.basename(projectRoot) || "mocha-app";

  writeAngularJson(dotMocha, name);
  writePackageJson(dotMocha, name, qmlNgDep);
  writeTsconfig(dotMocha);
  writeTsconfigApp(dotMocha);
  writeIndexHtml(path.join(srcDir, "index.html"));
  writeMainTs(path.join(srcDir, "main.ts"));
  writeStylesCss(path.join(srcDir, "styles.css"));

  // Run npm install
  logger.info("Installing Angular dependencies...");
  try {
    execSync("npm install --legacy-peer-deps", {
      cwd: dotMocha,
      stdio: "pipe",
      timeout: 120000,
    });
    logger.info("Dependencies installed.");

    // Generate a minimal .d.ts for qml-ng so the Angular compiler doesn't
    // try to type-check the qml-ng source files through the `file:` symlink.
    writeQmlNgTypes(path.join(dotMocha, "node_modules", "@mocha", "qml-ng", "dist"));
  } catch (err: any) {
    logger.warn("npm install had issues: " + (err.stderr?.toString() || err.message));
    logger.warn("Angular project may need manual `npm install` in .mocha/web/");
  }
}

function writeAngularJson(dotMocha: string, name: string): void {
  const content = `{
  "$schema": "./node_modules/@angular/cli/lib/config/schema.json",
  "version": 1,
  "newProjectRoot": "projects",
  "projects": {
    "${name}": {
      "projectType": "application",
      "root": "",
      "sourceRoot": "src",
      "prefix": "app",
      "architect": {
        "build": {
          "builder": "@angular-devkit/build-angular:application",
          "options": {
            "outputPath": "dist",
            "index": "src/index.html",
            "browser": "src/main.ts",
            "polyfills": ["zone.js"],
            "tsConfig": "tsconfig.app.json",
            "assets": [],
            "styles": ["src/styles.css"],
            "scripts": [],
            "preserveSymlinks": true
          },
          "configurations": {
            "production": { "budgets": [], "outputHashing": "all" },
            "development": { "optimization": false, "extractLicenses": false, "sourceMap": true }
          },
          "defaultConfiguration": "production"
        },
        "serve": {
          "builder": "@angular-devkit/build-angular:dev-server",
          "configurations": {
            "production": { "buildTarget": "${name}:build:production" },
            "development": { "buildTarget": "${name}:build:development" }
          },
          "defaultConfiguration": "development"
        }
      }
    }
  }
}
`;
  fs.writeFileSync(path.join(dotMocha, "angular.json"), content, "utf-8");
}

function writePackageJson(
  dotMocha: string,
  name: string,
  qmlNgDep: string,
): void {
  const pkg = {
    name,
    version: "0.0.0",
    private: true,
    scripts: {
      start: "ng serve",
      build: "ng build",
    },
    dependencies: {
      "@angular/common": "^20.0.0",
      "@angular/compiler": "^20.0.0",
      "@angular/core": "^20.0.0",
      "@angular/forms": "^20.0.0",
      "@angular/platform-browser": "^20.0.0",
      "@angular/platform-browser-dynamic": "^20.0.0",
      "@angular/router": "^20.0.0",
      "rxjs": "~7.8.0",
      "zone.js": "~0.15.0",
      "@mocha-framework/qml-ng": qmlNgDep,
    },
    devDependencies: {
      "@angular-devkit/build-angular": "^20.0.0",
      "@angular/cli": "^20.0.0",
      "@angular/compiler-cli": "^20.0.0",
      typescript: "~5.9.0",
    },
  };

  fs.writeFileSync(
    path.join(dotMocha, "package.json"),
    JSON.stringify(pkg, null, 2) + "\n",
    "utf-8",
  );
}

function writeTsconfig(dotMocha: string): void {
  const tsconfig = {
    compileOnSave: false,
    compilerOptions: {
      baseUrl: ".",
      outDir: "./dist/out-tsc",
      forceConsistentCasingInFileNames: true,
      strict: true,
      noImplicitOverride: true,
      noPropertyAccessFromIndexSignature: true,
      noImplicitReturns: true,
      noFallthroughCasesInSwitch: true,
      sourceMap: true,
      declaration: false,
      downlevelIteration: true,
      experimentalDecorators: true,
      moduleResolution: "node",
      importHelpers: true,
      target: "ES2022",
      module: "ES2022",
      useDefineForClassFields: false,
      lib: ["ES2022", "dom"],
      skipLibCheck: true,
    },
    angularCompilerOptions: {
      enableI18nLegacyMessageIdFormat: false,
      strictInjectionParameters: true,
      strictInputAccessModifiers: true,
      strictTemplates: false,
    },
  };

  fs.writeFileSync(
    path.join(dotMocha, "tsconfig.json"),
    JSON.stringify(tsconfig, null, 2) + "\n",
    "utf-8",
  );
}

function writeTsconfigApp(dotMocha: string): void {
  const tsconfig = {
    extends: "./tsconfig.json",
    compilerOptions: {
      outDir: "./out-tsc/app",
      types: [],
    },
    files: ["src/main.ts"],
    include: ["src/**/*.d.ts"],
    exclude: ["**/node_modules/**", "**/qml-ng/**"],
  };

  fs.writeFileSync(
    path.join(dotMocha, "tsconfig.app.json"),
    JSON.stringify(tsconfig, null, 2) + "\n",
    "utf-8",
  );
}

function writeIndexHtml(filePath: string): void {
  const content = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Mocha App</title>
  <base href="/">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/x-icon" href="favicon.ico">
</head>
<body>
  <app-root></app-root>
</body>
</html>
`;
  fs.writeFileSync(filePath, content, "utf-8");
}

function writeMainTs(filePath: string): void {
  const content = `import { bootstrapApplication } from "@angular/platform-browser";
import { provideZonelessChangeDetection, Component } from "@angular/core";
import { provideRouter, RouterOutlet } from "@angular/router";
import { routes } from "./app/qml-routes";
import { AppControllerComponent } from "./app/app.component";

@Component({
  selector: "app-root",
  standalone: true,
  imports: [RouterOutlet],
  template: "<router-outlet></router-outlet>",
})
class AppRoot {}

bootstrapApplication(AppRoot, {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(routes),
  ],
}).catch((err) => console.error(err));
`;
  fs.writeFileSync(filePath, content, "utf-8");
}

function writeStylesCss(filePath: string): void {
  const content = `/* You can add global styles to this file, and also import other style files */
body { margin: 0; font-family: system-ui, -apple-system, sans-serif; }
`;

  fs.writeFileSync(filePath, content, "utf-8");
}

/**
 * Run the codegen to produce Angular components in `.mocha/web/src/app/`.
 */
async function runCodegen(projectRoot: string, dotMocha: string): Promise<void> {
  try {
    const { generateWebProject } = await import("@mocha-framework/compiler-web/codegen");
    const srcAppDir = path.join(dotMocha, "src", "app");

    // The cache files live next to the source .qml.ts files. On first run
    // (or when the output directory is empty), clear the cache so all files
    // are regenerated.
    if (isFirstRun || !fs.existsSync(path.join(srcAppDir, "app.component.ts"))) {
      clearCache(projectRoot);
    }

    const result = await generateWebProject({
      srcDir: "src",
      outDir: srcAppDir,
      webBootstrap: false,
    });
    if (result.warnings.length > 0) {
      for (const w of result.warnings) logger.warn(w);
    }
    logger.info(`[codegen] wrote ${result.filesWritten.length} files`);
  } catch (err: any) {
    logger.error("Codegen failed:", err.message ?? err);
  }
}

/**
 * Start the Angular dev server via `ng serve`.
 */
async function startNgServe(
  dotMocha: string,
): Promise<ReturnType<typeof spawn>> {
  return new Promise<ReturnType<typeof spawn>>((resolve, reject) => {
    // Use npx to ensure we use the locally installed @angular/cli
    const cmd = "npx";
    const args = ["ng", "serve", "--port", "4200", "--open=false"];

    logger.info(`Starting Angular dev server (npx ng serve)...`);

    const child = spawn(cmd, args, {
      cwd: dotMocha,
      shell: true,
      stdio: "pipe",
    });

    child.stdout?.on("data", (data: Buffer) => {
      const text = data.toString();
      process.stdout.write(text);
      // ng serve writes URLs to stdout when ready
      if (text.includes("localhost")) {
        resolve(child);
      }
    });

    child.stderr?.on("data", (data: Buffer) => {
      process.stderr.write(data);
    });

    child.on("error", (err) => {
      logger.error("Failed to start ng serve:", err.message);
      reject(err);
    });

    // Timeout: if ng serve doesn't output localhost within 30s, proceed anyway
    setTimeout(() => {
      resolve(child);
    }, 30000);
  });
}

/**
 * Watch all `.qml.ts` files in `src/` and re-run codegen on change.
 */
async function startQmlWatcher(
  projectRoot: string,
  dotMocha: string,
): Promise<{ close: () => void }> {
  // Simple polling-based watch using the existing cache
  const srcDir = path.join(projectRoot, "src");

  const interval = setInterval(async () => {
    try {
      await runCodegen(projectRoot, dotMocha);
      // The codegen cache will skip unchanged files automatically
    } catch {}
  }, 2000);

  logger.info("[watch] Polling src/*.qml.ts every 2s for changes");

  return {
    close: () => clearInterval(interval),
  };
}

/**
 * Generate a minimal .d.ts file for @mocha-framework/qml-ng. Without this the Angular
 * compiler follows the `"types": "./src/index.ts"` field in qml-ng's
 * package.json and tries to type-check the entire qml-ng source tree
 * (which has strict-template errors). This stub prevents that.
 */
function writeQmlNgTypes(distDir: string): void {
  fs.mkdirSync(distDir, { recursive: true });
  const dts = path.join(distDir, "index.d.ts");
  if (fs.existsSync(dts)) return; // already exists

  // Collect all component/class names exported by qml-ng from the mjs bundle
  const exports: string[] = [];
  const mjsPath = path.join(distDir, "index.mjs");
  if (fs.existsSync(mjsPath)) {
    try {
      const content = fs.readFileSync(mjsPath, "utf-8");
      const classRe = /class\s+(\w+)\s*\{/g;
      let m;
      while ((m = classRe.exec(content)) !== null) {
        if (!exports.includes(m[1])) exports.push(m[1]);
      }
      // Also grab exported functions/constants
      const exportRe = /export\s+\{\s*([^}]+)\s*\}/g;
      while ((m = exportRe.exec(content)) !== null) {
        const names = m[1].split(",").map((s) => s.trim());
        for (const n of names) {
          if (n && !exports.includes(n)) exports.push(n);
        }
      }
    } catch {}
  }

  const stubs = exports
    .map((name) => `  ${name}: any;`)
    .join("\n");

  const moduleDecl = `declare module '@mocha-framework/qml-ng' {
${stubs}
  export function resolveVariant(variant: string, color: string): string;
  export function resolveColor(color: string): string;
}
`;

  fs.writeFileSync(dts, moduleDecl, "utf-8");
  logger.info("Generated qml-ng type stubs for Angular compiler.");
}

function findMochaRoot(entryPath: string): string | null {
  let dir = entryPath;
  for (let i = 0; i < 10; i++) {
    if (!dir || dir === "/") break;
    const pkgPath = path.join(dir, "package.json");
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
        if (pkg.name === "mocha" || (pkg.workspaces && Array.isArray(pkg.workspaces))) {
          return dir;
        }
      } catch {}
    }
    dir = path.dirname(dir);
  }
  return null;
}

function clearCache(projectRoot: string): void {
  const srcDir = path.join(projectRoot, "src");
  if (!fs.existsSync(srcDir)) return;
  try {
    for (const entry of fs.readdirSync(srcDir, { recursive: true })) {
      const fullPath = path.join(srcDir, String(entry));
      if (fullPath.endsWith(".mochacache")) {
        fs.unlinkSync(fullPath);
      }
    }
  } catch {}
}

function findEntry(): string | null {
  const candidates = [
    "src/App.qml.ts",
    "src/app.qml.ts",
    "src/main.qml.ts",
    "src/index.qml.ts",
    "App.qml.ts",
    "index.qml.ts",
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.resolve(process.cwd(), candidate))) {
      return candidate;
    }
  }
  const srcDir = path.resolve(process.cwd(), "src");
  if (fs.existsSync(srcDir)) {
    try {
      for (const entry of fs.readdirSync(srcDir, { recursive: true })) {
        const name = String(entry);
        if (name.endsWith(".qml.ts")) {
          return path.join("src", name);
        }
      }
    } catch {}
  }
  return null;
}
