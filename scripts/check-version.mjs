import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const packageJson = JSON.parse(await readFile(new URL("package.json", root), "utf8"));

for (const target of ["chrome", "safari"]) {
  const manifest = JSON.parse(await readFile(new URL(`manifests/${target}.json`, root), "utf8"));
  if (manifest.version !== packageJson.version) {
    throw new Error(`${target}: manifest ${manifest.version} no coincide con package.json ${packageJson.version}`);
  }
}

console.log(`Versiones sincronizadas: ${packageJson.version}`);
