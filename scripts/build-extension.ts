// Builds the Chrome extension into extension/dist and packs it into public/briefready-extension.zip.
// Pure Node (esbuild + fflate), so it works the same on Windows, macOS and Linux.
//   npm run build:extension
import { build } from "esbuild";
import { zipSync } from "fflate";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const dist = join(root, "extension", "dist");

async function main() {
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(join(dist, "icons"), { recursive: true });
  await build({
    entryPoints: { content: "extension/src/content.ts", background: "extension/src/background.ts", options: "extension/src/options.ts" },
    outdir: dist, bundle: true, format: "iife", target: "chrome110", minify: true, legalComments: "none", logLevel: "warning",
  });
  copyFileSync("extension/manifest.json", join(dist, "manifest.json"));
  copyFileSync("extension/options.html", join(dist, "options.html"));
  for (const f of readdirSync("extension/icons")) copyFileSync(join("extension/icons", f), join(dist, "icons", f));

  const files: Record<string, Uint8Array> = {};
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p); else files[relative(dist, p).split("\\").join("/")] = new Uint8Array(readFileSync(p));
    }
  };
  walk(dist);
  mkdirSync(join(root, "public"), { recursive: true });
  writeFileSync(join(root, "public", "briefready-extension.zip"), zipSync(files, { level: 9 }));
  console.log(`Built ${Object.keys(files).length} files -> extension/dist and public/briefready-extension.zip`);
}
main().catch((e) => { console.error(e); process.exit(1); });
