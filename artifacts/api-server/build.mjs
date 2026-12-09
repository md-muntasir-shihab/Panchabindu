import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { build as esbuild } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { readdir, readFile, rm, writeFile, copyFile, mkdir } from "node:fs/promises";

// Plugins (e.g. 'esbuild-plugin-pino') may use `require` to resolve dependencies
globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

async function buildAll() {
  const distDir = path.resolve(artifactDir, "dist");
  await rm(distDir, { recursive: true, force: true });

  // Vercel only needs the Express app: every api/*.mjs entry imports dist/app.mjs.
  // Skipping the CLI entry there keeps `includeFiles` (which must be a single glob)
  // from shipping a second 4 MB copy into each of the 11 functions.
  const entryPoints = { app: path.resolve(artifactDir, "src/app.ts") };
  if (!process.env.VERCEL) {
    entryPoints.index = path.resolve(artifactDir, "src/index.ts");
  }

  await esbuild({
    entryPoints,
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: distDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    // Some packages may not be bundleable, so we externalize them, we can add more here as needed.
    // Some of the packages below may not be imported or installed, but we're adding them in case they are in the future.
    // Examples of unbundleable packages:
    // - uses native modules and loads them dynamically (e.g. sharp)
    // - use path traversal to read files (e.g. @google-cloud/secret-manager loads sibling .proto files)
    external: [
      "*.node",
      "sharp",
      "better-sqlite3",
      "sqlite3",
      "canvas",
      "bcrypt",
      "argon2",
      "fsevents",
      "re2",
      "farmhash",
      "xxhash-addon",
      "bufferutil",
      "utf-8-validate",
      "ssh2",
      "cpu-features",
      "dtrace-provider",
      "isolated-vm",
      "lightningcss",
      "pg-native",
      "oracledb",
      "mongodb-client-encryption",
      "nodemailer",
      "handlebars",
      "knex",
      "typeorm",
      "protobufjs",
      "onnxruntime-node",
      "@tensorflow/*",
      "@prisma/client",
      "@mikro-orm/*",
      "@grpc/*",
      "@swc/*",
      "@aws-sdk/*",
      "@azure/*",
      // NOTE: @opentelemetry/api is intentionally NOT externalised. @sentry/node imports it at
      // runtime and it is a dependency-free pure-JS package, so bundling it keeps each serverless
      // function self-contained instead of failing at cold start with ERR_MODULE_NOT_FOUND.
      "@google-cloud/*",
      "@google/*",
      "googleapis",
      "firebase-admin",
      "@parcel/watcher",
      "@sentry/profiling-node",
      "@tree-sitter/*",
      "aws-sdk",
      "classic-level",
      "dd-trace",
      "ffi-napi",
      "grpc",
      "hiredis",
      "kerberos",
      "leveldown",
      "miniflare",
      "mysql2",
      "newrelic",
      "odbc",
      "piscina",
      "realm",
      "ref-napi",
      "rocksdb",
      "sass-embedded",
      "sequelize",
      "serialport",
      "snappy",
      "tinypool",
      "usb",
      "workerd",
      "wrangler",
      "zeromq",
      "zeromq-prebuilt",
      "playwright",
      "puppeteer",
      "puppeteer-core",
      "electron",
    ],
    // Source maps triple the bundle size (22 MB of the 36 MB dist) and every one of
    // the 11 Vercel functions ships a copy of this output. Keep them locally for
    // debugging, skip them in the Vercel build where they only waste artifact space.
    sourcemap: process.env.VERCEL ? false : "linked",
    // Vercel's free plan meters the stored size of every function bundle, and each
    // entry under /api ships this bundle. Minifying cuts it roughly in half; keepNames
    // keeps class/function names readable in stack traces.
    minify: Boolean(process.env.VERCEL),
    keepNames: Boolean(process.env.VERCEL),
    plugins: [
      // pino relies on workers to handle logging, instead of externalizing it we use a plugin to handle it
      esbuildPluginPino({ transports: ["pino-pretty"] })
    ],
    // Make sure packages that are cjs only (e.g. express) but are bundled continue to work in our esm output file
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
    `,
    },
  });

  // esbuild-plugin-pino injects the build-machine's absolute distDir (`const outputDir = "/app/applet/..."`).
  // Replace that hardcoded path with `globalThis.__dirname` so relocated containers (e.g. Cloud Run)
  // never attempt to resolve worker files from the build container's directory path.
  const hardcodedOutputDirLiteral = `const outputDir = ${JSON.stringify(distDir)};`;
  const entries = await readdir(distDir);
  await Promise.all(
    entries
      .filter((entry) => entry.endsWith(".mjs"))
      .map(async (entry) => {
        const filePath = path.join(distDir, entry);
        const content = await readFile(filePath, "utf8");
        if (content.includes(hardcodedOutputDirLiteral)) {
          await writeFile(
            filePath,
            content.replaceAll(
              hardcodedOutputDirLiteral,
              "const outputDir = globalThis.__dirname;",
            ),
            "utf8",
          );
        }
      }),
  );

  // The PDF engine ships two binary runtime assets that esbuild cannot trace:
  //  - the Noto Sans Bengali font (loaded via assets/fonts/ next to the bundle), and
  //  - the HarfBuzz wasm module. The bundled emscripten glue resolves the wasm
  //    relative to its own module file (app.mjs), so it must sit directly in dist/.
  // Vercel ships both via vercel.json -> functions.includeFiles; the local
  // `dist/` layout mirrors that so `npm start` and `scripts/dev.mjs` work too.
  const pdfAssets = [
    [
      path.resolve(artifactDir, "src/assets/fonts/NotoSansBengali-Regular.ttf"),
      path.join(distDir, "assets/fonts/NotoSansBengali-Regular.ttf"),
    ],
    [
      createRequire(import.meta.url).resolve("harfbuzzjs/dist/harfbuzz.wasm"),
      path.join(distDir, "harfbuzz.wasm"),
    ],
  ];
  for (const [source, target] of pdfAssets) {
    if (!existsSync(source)) {
      throw new Error(`PDF asset missing: ${source}`);
    }
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(source, target);
  }
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
