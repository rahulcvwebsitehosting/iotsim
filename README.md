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
- **Ctrl/⌘ + Enter runs the sketch** from anywhere, including from inside the editor.
- **Projects survive reload.** The whole project (parts, wires, code) autosaves to
  `localStorage` and can be exported/imported as JSON. A project that would not load again
  is never written, and a project that fails to load is kept as a restorable backup.
- **Wiring checks.** The inspector points out a `5V`/`GND` short, a module that is missing
  power or ground, and a wire that points at a pin that no longer exists.
- **A workbench of 106 parts.** LEDs, buttons, knobs, keypads, servos, buzzers, LCDs,
  NeoPixels, sensors, motor drivers, radios — search the parts drawer, drop them on the
  bench, and wire pin-to-pin like the real thing. A fidelity badge on every part tells you
  whether it is fully simulated or a visual model.
- **Two browsable screens besides the bench.** *All parts* draws the entire catalogue at
  rest — every card renders the same Wokwi element (or the same PCB face) the bench does,
  with a detail rail for pins, inspector controls and model status. *Samples* holds
  **213 complete projects** — one or more per part, each with the parts, the wires and a
  sketch that really compiles and fits the Uno. Opening one drops it straight on the bench.

## Quick start

```bash
npm install        # also copies ~53 MB of compiler assets into public/avr (gitignored)
npm run dev        # http://127.0.0.1:5173
```

Then in the app: press **Run**. The first run fetches the compiler assets (cached afterwards
by the browser); later runs compile in about a second.

```bash
npm run typecheck  # strict TypeScript, no emit
npm test           # vitest unit tests (netlist, diagnostics, samples)
npm run verify:libraries  # compile one sketch per bundled Arduino library
npm run verify:samples    # compile every one of the 213 sample sketches
npm run build      # typecheck + production bundle into dist/
npm run preview    # serve the production build
```

## What's in the box

**106 part definitions** across nine drawers — boards, basics, inputs, outputs, displays,
sensors, motion, connectivity and power. Highlights:

| Group | Simulated highlights |
| --- | --- |
| Basics | LED (with PWM brightness), RGB LED, resistor (pull-up / pull-down / series), pushbutton, slide switch, DIP-8 |
| Inputs | Potentiometer, analog joystick, 4×4 membrane keypad, tactile buttons |
| Outputs | Buzzer (tone from edges), servo (PWM capture), relay changeover contacts, DC motor |
| Displays | LCD1602 (parallel watch, cursor, blink and custom CGRAM glyphs), LED bar, 7-segment, NeoPixel ring/matrix/stick |
| Sensors | HC-SR04 ultrasonic, DHT22 climate, LDR/thermistor/pot boards, heart-rate pulse |

The rest of the drawer — I²C/SPI sensor boards, radios, OLED/TFT panels, motor drivers,
power modules — renders faithfully and wires up, but is labelled **visual model** until its
protocol is implemented. Each part's inspector note says exactly what is missing.

**Eight starter circuits** ship in the toolbar's *Starter circuits* menu: Blink, Button + LED,
Knob dimmer, Servo sweep, Ultrasonic ruler, LCD welcome, Keypad reader and DHT22 climate.
Loading one over an existing bench asks first, so a circuit is never lost by accident.

**213 sample projects** live behind the *Samples* screen — at least one for every catalogue
part, grouped by part, category and level (starter / everyday / advanced). They are ordinary
projects, not snippets: each carries its own Uno, parts, wires and sketch. `npm run
verify:samples` compiles all of them with the same toolchain the app uses, so a sample that
stops fitting the Uno's 32,256-byte application area fails the check instead of the user.

## Bundled Arduino libraries

Besides the prebuilt libraries that come with the compiler image (`Servo`, `DHT`,
`Adafruit_SSD1306`, `Adafruit_GFX`, `Firmata`, `VL53L0X`, `BMP085`, `Wire`, `SPI`), these
libraries are vendored into the compiler so that an ordinary `#include <Library.h>` just
works:

`LiquidCrystal` · `LiquidCrystal_I2C` · `Adafruit_NeoPixel` · `Keypad` · `Stepper` ·
`SoftwareSerial` · `EEPROM` · `IRremote`

The compiler builds one translation unit, so it appends the library sources to your sketch
automatically — you do not have to call anything special. `npm run verify:libraries`
compiles a tiny sketch per library and checks that it still fits into the Uno's 32,256-byte
application area:

| Library | Flash used | Library | Flash used |
| --- | --- | --- | --- |
| `LiquidCrystal` | 6,432 B | `SoftwareSerial` | 7,000 B |
| `LiquidCrystal_I2C` | 6,790 B | `EEPROM` | 5,566 B |
| `Adafruit_NeoPixel` | 7,302 B | `IRremote` | 11,828 B |
| `Keypad` | 7,322 B | `Stepper` | 6,536 B |

The sources, their upstream tags and their licences are documented in
[`vendor/arduino-libraries/README.md`](./vendor/arduino-libraries/README.md).

## How it works

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the full design. In short:

1. `src/compiler/` — a worker loads the WASM toolchain and runs `buildFirmware(sketch)`.
   Diagnostics are parsed by `src/compiler/diagnostics.ts` into `{file, line, column, message}`.
2. `src/model/` — Zod-validated project schema, autosave, and a union-find netlist that turns
   wires + part internals (button contacts, keypad rows/columns, relay changeover contacts,
   resistor pull-ups and pull-downs, GND aliases) into electrical nodes.
3. `src/simulation/` — a worker runs avr8js, applies external pin levels from the netlist
   (buttons, `INPUT_PULLUP` defaults, keypad matrix scans), and batches LED/serial/display
   state back to the UI. Sensor timing models (DHT22, HC-SR04, servo, NeoPixel, buzzer)
   run against the same clock. The clock advances by AVR cycles, so multi-cycle instructions
   cost what they cost on hardware.
4. `src/components/` — React UI: palette, canvas, SVG wires, Monaco editor, serial monitor.

## Licensing and third-party components

- **This application's source code** is MIT-licensed — see [`LICENSE`](./LICENSE).
- **`@horang-corp/avr-gcc-wasm`** ships GPLv3 compiler binaries. The binaries and generated
  assets under `public/avr/` are **not** committed to this repository; they are copied out of
  `node_modules` by the `postinstall` script on your own machine. See
  [`NOTICE.md`](./NOTICE.md) for what that means if you deploy a public copy of this app.
- **The vendored Arduino libraries** under `vendor/arduino-libraries/` *are* committed, each
  with its own upstream licence file. See
  [`vendor/arduino-libraries/README.md`](./vendor/arduino-libraries/README.md) and the
  table in [`NOTICE.md`](./NOTICE.md).
- **`avr8js`** is MIT. **`@wokwi/elements`** is MIT (visual elements only — all electrical
  behaviour here is implemented locally). **Monaco** is MIT.

## Known limitations

See [`KNOWN_LIMITATIONS.md`](./KNOWN_LIMITATIONS.md). Highlights: only AVR/Uno targets,
I²C/SPI/1-Wire buses are not protocol-modelled (those parts are visual models), there is no
full circuit solver, sensor values are inspector properties rather than circuit analysis, and
the serial monitor is output-only.

## Deploying to Vercel

The repository ships a `vercel.json` (Vite preset, `npm run build`, `dist` output, SPA
rewrites, caching headers). Import the repo at
[vercel.com/new](https://vercel.com/new) or run `vercel --prod` from the project root.

`public/avr/` is not uploaded — `npm ci` regenerates it from `node_modules` during the Vercel
build, so the deployed site serves the compiler from `/avr/`. Because those are GPLv3
binaries, read [`NOTICE.md`](./NOTICE.md) before pointing a public domain at the deployment.
