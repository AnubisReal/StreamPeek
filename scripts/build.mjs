import { build, context } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = process.argv[2] === "safari" ? "safari" : "chrome";
const watch = process.argv.includes("--watch");
const outputDir = resolve(projectRoot, "dist", target);

async function copyStatic() {
  await rm(outputDir, { recursive: true, force: true });
  await mkdir(resolve(outputDir, "popup"), { recursive: true });
  await mkdir(resolve(outputDir, "offscreen"), { recursive: true });
  await mkdir(resolve(outputDir, "assets", "brand"), { recursive: true });
  await mkdir(resolve(outputDir, "LICENSES"), { recursive: true });
  await mkdir(resolve(outputDir, "libav"), { recursive: true });

  const manifest = await readFile(resolve(projectRoot, "manifests", `${target}.json`), "utf8");
  await writeFile(resolve(outputDir, "manifest.json"), manifest);
  await cp(resolve(projectRoot, "src", "popup", "index.html"), resolve(outputDir, "popup", "index.html"));
  await cp(resolve(projectRoot, "src", "popup", "styles.css"), resolve(outputDir, "popup", "styles.css"));
  await cp(resolve(projectRoot, "src", "offscreen", "index.html"), resolve(outputDir, "offscreen", "index.html"));
  await cp(resolve(projectRoot, "assets", "brand", "streampeek-logo-concept-v2.png"), resolve(outputDir, "assets", "brand", "logo.png"));
  await cp(resolve(projectRoot, "assets", "brand", "streampeek-logo-concept-v2.png"), resolve(outputDir, "assets", "brand", "logo-glass.png"));
  await cp(resolve(projectRoot, "assets", "brand", "streampeek-logo-concept-v3.png"), resolve(outputDir, "assets", "brand", "logo-graphite.png"));
  await cp(resolve(projectRoot, "assets", "brand", "icons"), resolve(outputDir, "assets", "brand", "icons"), { recursive: true });
  for (const legalFile of ["LICENSE", "PRIVACY.md", "THIRD_PARTY_NOTICES.md"]) {
    await cp(resolve(projectRoot, legalFile), resolve(outputDir, legalFile));
  }
  await cp(resolve(projectRoot, "LICENSES"), resolve(outputDir, "LICENSES"), { recursive: true });
  const libavDist = resolve(projectRoot, "node_modules", "@libav.js", "variant-webcodecs", "dist");
  await cp(resolve(libavDist, "libav-webcodecs.js"), resolve(outputDir, "libav", "libav-webcodecs.js"));
  await cp(resolve(libavDist, "libav-6.10.9.0-webcodecs.wasm.js"), resolve(outputDir, "libav", "libav-6.10.9.0-webcodecs.wasm.js"));
  await cp(resolve(libavDist, "libav-6.10.9.0-webcodecs.wasm.wasm"), resolve(outputDir, "libav", "libav-6.10.9.0-webcodecs.wasm.wasm"));
}

await copyStatic();

const options = {
  absWorkingDir: projectRoot,
  entryPoints: {
    "background/index": "src/background/index.ts",
    "content/index": "src/content/index.ts",
    "popup/index": "src/popup/index.ts",
    "offscreen/index": "src/offscreen/index.ts"
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120", "safari17"],
  outdir: outputDir,
  sourcemap: true,
  minify: false,
  define: { __BROWSER_TARGET__: JSON.stringify(target) }
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log(`StreamPeek ${target}: watching ${outputDir}`);
} else {
  await build(options);
  console.log(`StreamPeek ${target}: built ${outputDir}`);
}
