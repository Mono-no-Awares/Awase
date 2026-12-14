import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = process.cwd();
const CHECK_BINARIES = process.argv.includes("--binaries");
const ERRORS = [];

const INSTALL_SCRIPT_ALLOWLIST = new Set([
  "node_modules/esbuild",
  "node_modules/fsevents",
]);

const EXPECTED_CARGO_SOURCE =
  'source = "registry+https://github.com/rust-lang/crates.io-index"';

const BUILD_RS_FORBIDDEN = [
  { name: "Command::new", regex: /Command::new/i },
  { name: "http://", regex: /http:\/\//i },
  { name: "https://", regex: /https:\/\//i },
  { name: "powershell", regex: /powershell/i },
  { name: "cmd.exe", regex: /cmd\.exe/i },
];

const SOURCE_FORBIDDEN = [
  { name: "discord.com/api/webhooks", regex: /discord\.com\/api\/webhooks/i },
  { name: "api.telegram.org", regex: /api\.telegram\.org/i },
  { name: "powershell", regex: /powershell/i },
  { name: "cmd.exe", regex: /cmd\.exe/i },
  { name: "appdata\\\\local\\\\amd", regex: /appdata\\+local\\+amd/i },
  { name: "eval(", regex: /\beval\s*\(/i },
  { name: "new Function(", regex: /\bnew\s+Function\s*\(/i },
];

const BINARY_FORBIDDEN = [
  { name: "discord.com/api/webhooks", regex: /discord\.com\/api\/webhooks/i },
  { name: "api.telegram.org", regex: /api\.telegram\.org/i },
  { name: "AppData\\\\Local\\\\AMD", regex: /appdata\\+local\\+amd/i },
];

function rel(filePath) {
  return path.relative(ROOT, filePath).replace(/\\/g, "/");
}

function collectFiles(dirPath, extensions) {
  const results = [];
  if (!fs.existsSync(dirPath)) {
    return results;
  }
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath, extensions));
    } else if (entry.isFile() && extensions.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

function checkPackageLock() {
  const lockPath = path.join(ROOT, "package-lock.json");
  if (!fs.existsSync(lockPath)) {
    ERRORS.push("Missing package-lock.json");
    return 0;
  }
  const data = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const packages = data.packages;
  if (!packages || typeof packages !== "object") {
    ERRORS.push("Invalid package-lock.json: missing packages map");
    return 0;
  }
  let count = 0;
  for (const [pkgPath, meta] of Object.entries(packages)) {
    count += 1;
    if (
      meta.resolved &&
      typeof meta.resolved === "string" &&
      !meta.resolved.startsWith("https://registry.npmjs.org/")
    ) {
      ERRORS.push(
        `package-lock.json: untrusted resolved URL for "${pkgPath}": ${meta.resolved}`,
      );
    }
    if (
      meta.hasInstallScript === true &&
      !INSTALL_SCRIPT_ALLOWLIST.has(pkgPath)
    ) {
      ERRORS.push(
        `package-lock.json: unexpected install script in "${pkgPath}"`,
      );
    }
  }
  return count;
}

function checkCargoLock() {
  const lockPath = path.join(ROOT, "src-tauri", "Cargo.lock");
  if (!fs.existsSync(lockPath)) {
    ERRORS.push("Missing src-tauri/Cargo.lock");
    return 0;
  }
  const lines = fs.readFileSync(lockPath, "utf8").split(/\r?\n/);
  let sourceCount = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line.startsWith("source = ")) {
      sourceCount += 1;
      if (line !== EXPECTED_CARGO_SOURCE) {
        ERRORS.push(
          `src-tauri/Cargo.lock:${i + 1}: untrusted crate source: ${line}`,
        );
      }
    }
  }
  return sourceCount;
}

function checkBuildRs() {
  const buildPath = path.join(ROOT, "src-tauri", "build.rs");
  if (!fs.existsSync(buildPath)) {
    ERRORS.push("Missing src-tauri/build.rs");
    return;
  }
  const content = fs.readFileSync(buildPath, "utf8");
  for (const rule of BUILD_RS_FORBIDDEN) {
    if (rule.regex.test(content)) {
      ERRORS.push(`src-tauri/build.rs: forbidden pattern "${rule.name}"`);
    }
  }
}

function checkSourceFiles() {
  const frontendFiles = collectFiles(
    path.join(ROOT, "src"),
    new Set([".ts", ".tsx", ".js", ".jsx"]),
  );
  const rustFiles = collectFiles(
    path.join(ROOT, "src-tauri", "src"),
    new Set([".rs"]),
  );
  const allFiles = [...frontendFiles, ...rustFiles];
  for (const filePath of allFiles) {
    const relPath = rel(filePath);
    const content = fs.readFileSync(filePath, "utf8");
    for (const rule of SOURCE_FORBIDDEN) {
      if (rule.regex.test(content)) {
        ERRORS.push(`${relPath}: forbidden pattern "${rule.name}"`);
      }
    }
  }
  return allFiles.length;
}

function checkBinaries() {
  const targets = [];
  const exePath = path.join(ROOT, "src-tauri", "target", "release", "awase.exe");
  if (fs.existsSync(exePath)) {
    targets.push(exePath);
  } else {
    ERRORS.push(`Missing release binary: ${rel(exePath)}`);
  }

  const nsisDir = path.join(
    ROOT,
    "src-tauri",
    "target",
    "release",
    "bundle",
    "nsis",
  );
  let installerCount = 0;
  if (fs.existsSync(nsisDir)) {
    for (const entry of fs.readdirSync(nsisDir, { withFileTypes: true })) {
      if (
        entry.isFile() &&
        /^Awase_.*_x64-setup\.exe$/i.test(entry.name)
      ) {
        targets.push(path.join(nsisDir, entry.name));
        installerCount += 1;
      }
    }
  }
  if (installerCount === 0) {
    ERRORS.push(`Missing NSIS installer under ${rel(nsisDir)}`);
  }

  const hashes = [];
  for (const binPath of targets) {
    const buf = fs.readFileSync(binPath);
    const sha256 = crypto
      .createHash("sha256")
      .update(buf)
      .digest("hex")
      .toUpperCase();
    const ascii = buf.toString("latin1");
    for (const rule of BINARY_FORBIDDEN) {
      if (rule.regex.test(ascii)) {
        ERRORS.push(`${rel(binPath)}: forbidden ASCII indicator "${rule.name}"`);
      }
    }
    hashes.push({ file: rel(binPath), size: buf.length, sha256 });
  }
  return hashes;
}

const npmCount = checkPackageLock();
const cargoSourceCount = checkCargoLock();
checkBuildRs();
const sourceCount = checkSourceFiles();
const binaryHashes = CHECK_BINARIES ? checkBinaries() : [];

if (ERRORS.length > 0) {
  console.error("Security check FAILED:");
  for (const err of ERRORS) {
    console.error(` - ${err}`);
  }
  process.exit(1);
}

console.log(
  `Security check OK (npm=${npmCount}, cargo_sources=${cargoSourceCount}, source_files=${sourceCount})`,
);
for (const item of binaryHashes) {
  console.log(`SHA256 ${item.file} (${item.size} bytes): ${item.sha256}`);
}
