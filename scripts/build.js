import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const home = fileURLToPath(new URL("../", import.meta.url));
const output = join(home, "build");
const frontend = ["index.html", "distribution", "intake", "review", "topology", "web", "workbench", "samples"];
const excluded = new Set(["workbench/cli.js", "workbench/local-files.js"]);

async function collect(directory) {
  if (directory.includes(".")) {
    return [directory];
  }
  const files = await readdir(join(home, directory));
  return files.sort()
    .map(file => directory + "/" + file)
    .filter(file => !excluded.has(file));
}

const files = (await Promise.all(frontend.map(collect))).flat();
const manifest = {};
for (const name of [...files, ...excluded]) {
  if (name.endsWith(".js")) {
    const result = spawnSync(process.execPath, ["--check", join(home, name)], { encoding: "utf8" });
    if (result.status !== 0) {
      throw new Error(result.stderr || "Syntax check failed for " + name);
    }
  }
}
await mkdir(output, { recursive: true });
for (const name of files) {
  const source = join(home, name);
  const destination = join(output, name);
  await mkdir(dirname(destination), { recursive: true });
  await cp(source, destination);
  const bytes = await readFile(source);
  manifest[name] = createHash("sha256").update(bytes).digest("hex");
}
await writeFile(join(output, "build-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("Built " + files.length + " browser files with SHA-256 inventory.");
