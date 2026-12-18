////////////////////////////////////////////////////////////////////////////
//
// Copyright 2026 Realm Inc.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
//
////////////////////////////////////////////////////////////////////////////

const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

const [binary, expectedArch] = process.argv.slice(2);
const architectures = {
  x64: { elfMachine: 0x3e, label: "x86_64" },
  arm64: { elfMachine: 0xb7, label: "aarch64" },
};

function parseVersion(version) {
  const parts = version.split(".").map((part) => Number(part));
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) {
      return left[index] - right[index];
    }
  }
  return 0;
}

function formatVersion(version) {
  return version.slice(0, 3).join(".");
}

if (!binary || !architectures[expectedArch]) {
  console.error("usage: node scripts/verify-linux-node-prebuild.js <realm.node> <x64|arm64>");
  process.exit(2);
}

if (!fs.existsSync(binary)) {
  console.error(`missing binary: ${binary}`);
  process.exit(1);
}

function objdump(args) {
  return execFileSync("objdump", [...args, binary], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

const privateHeader = objdump(["-p"]);
const expectedArchitecture = architectures[expectedArch];
const elfHeader = Buffer.alloc(20);
const descriptor = fs.openSync(binary, "r");
try {
  fs.readSync(descriptor, elfHeader, 0, elfHeader.length, 0);
} finally {
  fs.closeSync(descriptor);
}

if (
  elfHeader.readUInt32BE(0) !== 0x7f454c46 ||
  elfHeader[5] !== 1 ||
  elfHeader.readUInt16LE(18) !== expectedArchitecture.elfMachine
) {
  console.error(`architecture mismatch: expected a little-endian ELF for ${expectedArchitecture.label}`);
  process.exit(1);
}
const actualArch = expectedArchitecture.label;

const maxAllowedGlibc = parseVersion(process.env.REALM_MAX_GLIBC || "2.28");
const glibcVersions = [...new Set([...privateHeader.matchAll(/\bGLIBC_(\d+(?:\.\d+)+)/g)].map((match) => match[1]))]
  .map(parseVersion)
  .sort(compareVersions);
const maxGlibc = glibcVersions[glibcVersions.length - 1];

if (maxGlibc && compareVersions(maxGlibc, maxAllowedGlibc) > 0) {
  console.error(
    `glibc requirement ${formatVersion(maxGlibc)} exceeds supported baseline ${formatVersion(maxAllowedGlibc)}`,
  );
  process.exit(1);
}

const needed = [...privateHeader.matchAll(/^\s*NEEDED\s+(\S+)/gm)].map((match) => match[1]);
const forbiddenRuntimes = needed.filter((library) => /^libstdc\+\+\.so|^libgcc_s\.so/.test(library));
if (forbiddenRuntimes.length > 0) {
  console.error(`private C++ runtimes must be statically linked, found: ${forbiddenRuntimes.join(", ")}`);
  process.exit(1);
}

console.log(
  `${binary}: arch=${actualArch}, max-glibc=${maxGlibc ? formatVersion(maxGlibc) : "none"}, dynamic-deps=${needed.join(
    ", ",
  )}`,
);
