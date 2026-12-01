# IOTSim — Browser Arduino Simulator

A Wokwi-style Arduino simulator that runs **entirely in your browser**. Drag an Uno and some
parts onto the canvas, wire them up, write a sketch, press **Run**, and watch real AVR firmware
drive the LEDs and serial monitor.

**Live demo: [iotsimcv.vercel.app](https://iotsimcv.vercel.app)**

- **Real firmware, not a mock.** Sketches are compiled to AVR machine code with
  [`@horang-corp/avr-gcc-wasm`](https://www.npmjs.com/package/@horang-corp/avr-gcc-wasm)
  (a WebAssembly port of avr-gcc) and executed by
  [`avr8js`](https://github.com/avrdjs/avr8js) — an ATmega328P emulator written in TypeScript.
  `digitalWrite`, `delay`, `Serial.println`, timers and pin-change interrupts all behave as they
  would on hardware.
- **No backend.** Compilation happens in a Web Worker; emulation runs in another Web Worker.
  Nothing about your sketch ever leaves the page. No `arduino-cli`, no server, no cloud.
- **Compile errors map to editor lines.** GCC diagnostics are parsed and shown as Monaco
  markers plus a clickable problem list.
- **Projects survive reload.** The whole project (parts, wires, code) autosaves to
  `localStorage` and can be exported/imported as JSON.

## Quick start

```bash
npm install        # also copies ~53 MB of compiler assets into public/avr (gitignored)
npm run dev        # http://127.0.0.1:5173
```

Then in the app: press **Run**. The first run fetches the compiler assets (cached afterwards
by the browser); later runs compile in about a second.

```bash
npm run typecheck  # strict TypeScript, no emit
npm test           # vitest unit tests (netlist, diagnostics)
npm run build      # typecheck + production bundle into dist/
npm run preview    # serve the production build
```

## What's in the box

| Part | Notes |
| --- | --- |
| Arduino Uno | ATmega328P @ 16 MHz, all digital/analog/power header pins |
| LED | Anode/cathode, colour selectable |
| Resistor | 220 Ω … 1 MΩ, treated as a conductor for netlist purposes |
| Pushbutton | Momentary; internal side pairs joined, sides joined only while pressed |

Two examples ship with the app: **Blink** (LED on pin 13 + serial) and **Button + LED**
(pushbutton on pin 2 with `INPUT_PULLUP`).

## How it works

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the full design. In short:

1. `src/compiler/` — a worker loads the WASM toolchain and runs `buildFirmware(sketch)`.
   Diagnostics are parsed by `src/compiler/diagnostics.ts` into `{file, line, column, message}`.
2. `src/model/` — Zod-validated project schema, autosave, and a union-find netlist that turns
   wires + part internals (button contacts, GND aliases) into electrical nodes.
3. `src/simulation/` — a worker runs avr8js, applies external pin levels from the netlist
   (buttons, `INPUT_PULLUP` defaults), and batches LED/serial state back to the UI.
4. `src/components/` — React UI: palette, canvas, SVG wires, Monaco editor, serial monitor.

## Licensing and third-party components

- **This application's source code** is MIT-licensed — see [`LICENSE`](./LICENSE).
- **`@horang-corp/avr-gcc-wasm`** ships GPLv3 compiler binaries. The binaries and generated
  assets under `public/avr/` are **not** committed to this repository; they are copied out of
  `node_modules` by the `postinstall` script on your own machine. See
  [`NOTICE.md`](./NOTICE.md) for what that means if you deploy a public copy of this app.
- **`avr8js`** is MIT. **`@wokwi/elements`** is MIT (visual elements only — all electrical
  behaviour here is implemented locally). **Monaco** is MIT.

## Known limitations

See [`KNOWN_LIMITATIONS.md`](./KNOWN_LIMITATIONS.md). Highlights: no analog sensors, no SPI/I2C
peripherals, resistors are ideal conductors, and the serial monitor is output-only.

## Deploying to Vercel

The repository ships a `vercel.json` (Vite preset, `npm run build`, `dist` output, SPA
rewrites, caching headers). Import the repo at
[vercel.com/new](https://vercel.com/new) or run `vercel --prod` from the project root.

`public/avr/` is not uploaded — `npm ci` regenerates it from `node_modules` during the Vercel
build, so the deployed site serves the compiler from `/avr/`. Because those are GPLv3
binaries, read [`NOTICE.md`](./NOTICE.md) before pointing a public domain at the deployment.

