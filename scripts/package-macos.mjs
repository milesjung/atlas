import { execFileSync } from "node:child_process";
import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const target = process.argv[2];
if (
  process.platform !== "darwin" ||
  process.argv.length !== 3 ||
  !isAbsolute(target) ||
  !target.endsWith(".app")
)
  throw Error(
    "On macOS run node scripts/package-macos.mjs /absolute/path/Atlas.app",
  );
if (existsSync(target))
  throw Error("Choose a new path. The destination already exists.");
if (Number(process.versions.node.split(".")[0]) < 24)
  throw Error("Use Node 24 or newer.");
const start = "NEXT_TELEMETRY_DISABLED=1 next start -H 127.0.0.1";
if (
  JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts.start !==
  start
)
  throw Error("Expected the Atlas loopback start command.");
accessSync(join(root, ".next/BUILD_ID"));
accessSync(join(root, "node_modules/.bin/next"), constants.X_OK);
const node = process.execPath;
const npm = realpathSync(resolve(dirname(node), "npm"));
if (!npm.endsWith("/npm-cli.js"))
  throw Error(
    "Install npm alongside Node with the standard npm-cli.js entry point.",
  );
const scratch = mkdtempSync(join(tmpdir(), "atlas-launcher-"));
const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });
try {
  const binary = join(scratch, "Atlas");
  run("/usr/bin/swiftc", [
    "-module-cache-path",
    join(scratch, "cache"),
    join(root, "scripts/desktop/main.swift"),
    "-o",
    binary,
  ]);
  // Claim an entirely new directory, including if another process created the target during compilation.
  mkdirSync(target, { mode: 0o700 });
  const contents = join(target, "Contents");
  mkdirSync(contents);
  mkdirSync(join(contents, "MacOS"));
  mkdirSync(join(contents, "Resources"));
  copyFileSync(binary, join(contents, "MacOS/Atlas"), constants.COPYFILE_EXCL);
  writeFileSync(
    join(contents, "Resources/settings.json"),
    JSON.stringify({ root, node, npm, start }),
    { flag: "wx" },
  );
  writeFileSync(
    join(contents, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Atlas</string>
<key>CFBundleExecutable</key><string>Atlas</string>
<key>CFBundleIdentifier</key><string>local.atlas.launcher</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>LSUIElement</key><true/>
</dict></plist>`,
    { flag: "wx" },
  );
  run("/usr/bin/plutil", ["-lint", join(contents, "Info.plist")]);
  run("/usr/bin/codesign", ["--force", "--sign", "-", target]);
  run("/usr/bin/codesign", ["--verify", "--strict", target]);
  console.log("Created", target);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
