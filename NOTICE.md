# NOTICE — compiler binaries and deployment

## Why `public/avr/` is not in this repository

The browser compiler is `@horang-corp/avr-gcc-wasm`, which bundles **GPLv3**-licensed
avr-gcc/avr-binutils WebAssembly binaries plus an Arduino core. Those files are copied into
`public/avr/` by `npm run postinstall` (see `scripts/copy-compiler-assets.mjs`) so the app can
serve them. The directory is **gitignored on purpose**:

- it is generated from `node_modules`, not authored here, and
- redistributing GPLv3 binaries obliges you to offer the corresponding source, which this
  repository does not package.

So: cloning and running this repo locally is fine — you fetch the toolchain from npm yourself.

## If you deploy a public copy of this site

Serving `public/avr/` (i.e. running the compiler in production) distributes GPLv3 object code
to every visitor. GPLv3 §6 requires you to accompany it with **Corresponding Source** — the
complete source of avr-gcc, binutils, and the Arduino core as packaged by
`@horang-corp/avr-gcc-wasm`, plus the scripts used to control installation of the compiled
work. Before making a deployment public, either:

1. satisfy GPLv3 for the compiler components (provide the corresponding source alongside the
   deployment), or
2. do not ship `public/avr/` and disable compilation in production.

The MIT-licensed application code in `src/` is a separate work and is not required to be
relicensed under the GPL merely by being combined with the toolchain at runtime; the
obligation attaches to the binaries you distribute.

## Other dependencies

| Package | License | Role |
| --- | --- | --- |
| `avr8js` | MIT | ATmega328P emulation |
| `@wokwi/elements` | MIT | Visual part rendering only (no electrical simulation) |
| `monaco-editor` | MIT | Code editor |
| `react`, `react-dom` | MIT | UI |
| `zod` | MIT | Project schema validation |
| `@horang-corp/avr-gcc-wasm` | GPLv3 (binaries) | AVR compilation (not redistributed here) |
