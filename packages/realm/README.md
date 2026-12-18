<div align="center">

# realmz

**Realm — with the commit path rebuilt for performance.**
A drop-in, performance-hardened patch of [Realm JS](https://github.com/realm/realm-js) `v12.15.0`.

[![npm version](https://img.shields.io/npm/v/realmz)](https://www.npmjs.com/package/realmz)
[![release](https://img.shields.io/github/v/release/lh0x00/realmz)](https://github.com/lh0x00/realmz/releases)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](https://github.com/lh0x00/realmz/blob/feature/storage-engine-hardening/LICENSE)

</div>

```
npm install realmz
```

```diff
- import Realm from "realm";
+ import Realm from "realmz";
```

Same API, same file format, same core — everything you know from Realm 12.x works
unchanged. What changes is underneath: **20 surgical patches to the storage engine's
commit machinery**, each one hypothesis-driven, measured before and after, and
documented in an open [research series](https://github.com/lh0x00/realmz/tree/feature/storage-engine-hardening/research/storage-durability).

---

## What this patch does

MongoDB deprecated the Realm SDKs in September 2024 and storage-engine development
had stopped long before that. The commit path still carries design decisions made
for hardware and kernels of a decade ago. realmz reworks exactly that layer —
nothing else.

### 1. `writeAsync()` — commits that don't block your event loop

Upstream Realm executes every commit — including the disk sync — **on the JS thread**.
A 5 ms commit is 5 ms of frozen UI, frozen event loop, frozen everything.

`writeAsync` moves the commit onto Realm's scheduler thread, batches bursts of up to
**20 commits into a single disk-sync round**, and resolves the promise strictly *after*
the commit reaches durable storage:

```js
await realm.writeAsync(() => {
  realm.create("Message", { id: 1, text: "durable before this line runs" });
});
// commit is on disk here — and your event loop never felt it
```

### 2. `syncProtocol: "minimal2"` — the redundancy, measured out

The upstream commit protocol issues window-granularity `msync(MS_SYNC)` rounds that
scan whole memory windows regardless of how much actually changed — sequentially,
per window, per commit. Profiling proved these rounds coverage-redundant on macOS
(and worse on Linux, where each `msync` is a full `fdatasync` equivalent). `minimal2`
eliminates them with **identical ordering and durability guarantees**:

```js
const realm = new Realm({
  path: "app.realm",
  schema: [Message],
  syncProtocol: "minimal2", // "legacy" | "minimal" | "minimal2"
});
```

Per-Realm, validated at open time, no migration needed — the protocol only changes
*how* commits hit the disk, never the file format. A process-wide default can still
be set with the `REALM_SYNC_PROTOCOL` environment variable; the per-Realm option
takes precedence.

### 3. Benchmarks — measured, not claimed

Apple M4, macOS, Node 20. Frozen workload definitions
([`bench/WORKLOADS.md`](https://github.com/lh0x00/realmz/blob/feature/storage-engine-hardening/bench/WORKLOADS.md)),
300 measured iterations per cell, same hardware, same binary except the commit protocol.
Small-commit latency, p50 — lower is better:

| workload | upstream (legacy) | realmz `minimal2` | speedup |
|---|---:|---:|---:|
| W1 — tiny object per commit | 786 µs | **273 µs** | **2.9×** |
| W7 — create+delete churn | 833 µs | **268 µs** | **3.1×** |
| W1 — tiny, AES-256 encrypted | 2552 µs | **2071 µs** | **1.2×** |
| W2 — 1000 objects per commit | 20.8 ms | 21.3 ms | ~1× parity |

`writeAsync` throughput, 20-commit burst — batching amortizes the durability cost:

| | total wall time |
|---|---:|
| 20 × `write()` (serial, blocking) | 11.7 ms |
| 20 × `writeAsync()` (burst, batched) | **5.8 ms** |

How to read these honestly:

- **The win is commit latency, not bulk throughput.** Large batches are dominated by
  object materialization and memcpy, not sync machinery — parity there is expected.
- Single-platform measurements (macOS/arm64). Ratios transfer better than absolutes;
  Linux numbers are on the roadmap.
- The durability contract is unchanged: commits are ordered and survive process
  crashes. Like upstream — and default SQLite — power-loss durability (`F_FULLFSYNC`
  semantics) is *not* on the commit path; it costs ~4 ms/commit on this hardware,
  which is why nothing mobile does it.
- Full methodology and raw data: [`research/storage-durability/`](https://github.com/lh0x00/realmz/tree/feature/storage-engine-hardening/research/storage-durability).

### Platform support

Prebuilt binaries download automatically at install time — no toolchain needed:

| platform | status |
|---|---|
| macOS arm64 (Apple Silicon) | ✅ prebuilt |
| macOS x64 (Intel) | ✅ prebuilt |
| Linux x64 | ✅ prebuilt |
| Linux arm64 | ✅ prebuilt |
| Windows x64 | ✅ prebuilt |
| React Native | ⚠️ unvalidated — use upstream `realm` for RN production |

Node.js 18+. Versioning honesty: realmz `12.15.x` = upstream **v12.15.0** base +
patches. The npm `realm@20.x` line is maintenance/compat versioning of the same
engine, not engine development — we keep the base version visible in ours.

---
---

# The Realm Database

*Everything below is the original Realm you know — unchanged in realmz.*

Realm is a mobile database that runs directly inside phones, tablets or wearables.
This project hosts the JavaScript & TypeScript implementation of Realm, supporting
React Native (JSC & Hermes on iOS & Android), Node.js and Electron
(on Windows, MacOS and Linux).

> [!NOTE]
> MongoDB announced the deprecation of Atlas Device Sync + Realm SDKs in September
> 2024 ([upstream notice](https://www.mongodb.com/docs/atlas/device-sdks/deprecation/)).
> The local database — everything on this page — is fully functional and needs no
> cloud service. realmz maintains the engine going forward.

## Features

* **Mobile-first:** Realm is the first database built from the ground up to run directly inside phones, tablets and wearables.
* **Simple:** Data is directly [exposed as objects](https://www.mongodb.com/docs/atlas/device-sdks/sdk/node/realm-files/) and [queryable by code](https://www.mongodb.com/docs/atlas/device-sdks/sdk/node/crud/query-data/), removing the need for ORM's riddled with performance & maintenance issues.
* **Modern:** The database supports relationships, generics, and vectorization.
* **Fast:** It is faster than even raw SQLite on common operations, while maintaining an extremely rich feature set. *(Faster still with realmz — see benchmarks above.)*

## Getting Started

Please see the detailed instructions in the docs to use [Realm for Node.js](https://www.mongodb.com/docs/atlas/device-sdks/sdk/node/) and [Realm for React Native](https://www.mongodb.com/docs/atlas/device-sdks/sdk/react-native/). Please notice that currently only Node.js version 18 or later is supported. For React Native users, there is a [compatibility matrix](https://github.com/realm/realm-js/blob/HEAD/COMPATIBILITY.md) showing which versions are supported.

## Documentation

The documentation for React Native can be found at [mongodb.com/docs/atlas/device-sdks/sdk/react-native/](https://www.mongodb.com/docs/atlas/device-sdks/sdk/react-native/), for Node.js at [mongodb.com/docs/atlas/device-sdks/sdk/node/](https://www.mongodb.com/docs/atlas/device-sdks/sdk/node/). The API reference is located at [docs.mongodb.com/realm-sdks/js/latest/](https://docs.mongodb.com/realm-sdks/js/latest/).

If you are using React Native, also take a look at [`@realm/react`](https://www.npmjs.com/package/@realm/react), which provides React hooks to make working with Realm easier.

### TypeScript models

[TypeScript](https://www.typescriptlang.org/) support consists of accurate TypeScript definitions plus [`@realm/babel-plugin`](https://www.npmjs.com/package/@realm/babel-plugin) to transform TypeScript classes to Realm schemas:

```typescript
class Task extends Realm.Object<Task, "description"> {
  _id = new Realm.BSON.ObjectId();
  description!: string;
  @index
  isComplete = false;

  static primaryKey = "_id";

  constructor(realm, description: string) {
    super(realm, { description });
  }
}
```

## Template apps

TypeScript templates to get started quickly:

- [Expo](https://github.com/realm/realm-js/tree/main/templates/expo-template#readme)
- [React Native](https://github.com/realm/realm-js/tree/main/templates/react-native-template#readme)

## Getting Help

* **Need help with your code?**: Look for previous questions on the [#realm tag](https://stackoverflow.com/questions/tagged/realm?sort=newest) — or [ask a new question](https://stackoverflow.com/questions/ask?tags=realm).
* **Have a bug to report?** [Open an issue on the fork](https://github.com/lh0x00/realmz/issues/new). If possible, include the version, a full log, the Realm file, and a project that shows the issue.
* **Have a feature request?** [Open an issue](https://github.com/lh0x00/realmz/issues/new). Tell us what the feature should do, and why you want the feature.

## Known issues

* Realm is not compatible with the legacy Chrome Debugger. The following debugging methods are supported:
   * [Hermes Debugger](https://reactnative.dev/docs/debugging#opening-the-debugger) is the recommended way for debugging modern React Native apps.
   * [Safari](https://reactnative.dev/docs/debugging#safari-developer-tools) also has a similar feature set, but requires [some setup](https://blog.nparashuram.com/2019/10/debugging-react-native-ios-apps-with.html) and only supports debugging in iOS.

## Troubleshooting missing binary

If after installing you hit `Could not find the Realm binary`:

**Compatibility** — consult [`COMPATIBILITY.md`](https://github.com/realm/realm-js/blob/HEAD/COMPATIBILITY.md) for supported `node` / `react-native` / `expo` versions.

**React Native iOS** — usually stale pods: run `npx pod-install`. If that doesn't help, clear caches:

```
rm -rf ios/Pods
rm ios/Podfile.lock
rm -rf ~/Library/Developer/Xcode/DerivedData
```

**React Native Android** — usually a stale build: `cd android && ./gradlew clean`, then rebuild.

**Node.js / Electron** — realmz downloads prebuilt binaries from its
[GitHub releases](https://github.com/lh0x00/realmz/releases) at install time.
The supported Linux baseline for these prebuilds is glibc 2.28 or newer (the
same floor as official Node.js 18+ Linux binaries); libstdc++ and libgcc are
linked into the binary rather than required as system libraries. If the
download failed (proxy, offline), check that
`node_modules/realmz/prebuilds/node/realm.node` exists; reinstalling with network
access fixes it.

**npm 12+** — recent npm versions block install scripts by default, which
silently skips the binary download. If `prebuilds/node/realm.node` is missing
after install, allow the script once per project:

```
npm install-scripts approve realmz
npm rebuild realmz
```

## Building from source

```bash
git clone --recursive https://github.com/lh0x00/realmz.git
cd realm-js && npm install
```

Releases are tag-triggered CI: Linux binaries build in GitHub Actions, macOS
binaries are cross-compiled and attached, npm publish is automatic. See
[`.github/workflows/hardened-release.yml`](https://github.com/lh0x00/realmz/blob/feature/storage-engine-hardening/.github/workflows/hardened-release.yml).
For general SDK build instructions, see [building.md](https://github.com/realm/realm-js/blob/HEAD/contrib/building.md).

## License

Apache-2.0, inherited from upstream. Realm is a trademark of MongoDB, Inc.;
this fork is not affiliated with or endorsed by MongoDB.
