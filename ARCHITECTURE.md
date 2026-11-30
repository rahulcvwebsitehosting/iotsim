# IOTSim — Browser-Only Arduino/Embedded Simulator Architecture

**Status:** Step 0 complete — feasibility validated, architecture proposed, implementation not started.
**Scope:** Browser-only. No backend, no native toolchains, no QEMU, no ESP32.
**Working title:** IOTSim (rename freely).

---

## 1. Goal

Build a Wokwi-style simulator that runs entirely in the browser:

1. Drag a board and parts onto a canvas.
2. Wire the parts to the board.
3. Edit an Arduino sketch in a real code editor.
4. Press **Run**.
5. A real AVR firmware image is compiled in the browser and executed cycle-by-cycle; LEDs, buttons, servos, displays, and the Serial Monitor react to the actual firmware.

This is **not** a visual mock. The firmware must be real, the CPU must be real, and part behaviour must be driven by the firmware's pins and buses.

### MVP definition of done

- Drag an Arduino Uno and an LED onto the canvas.
- Wire the LED (with a resistor) to pin 13 and GND.
- Paste the standard Blink sketch.
- Press **Run**.
- The LED blinks at the correct 500 ms cadence.
- A compile error is shown as a Monaco marker on the correct sketch line.
- The project survives a page reload (localStorage).

### Non-goals for the MVP

- Cloud accounts, server-side compilation, collaboration.
- ESP32 emulation.
- RP2040 code editing.
- Arbitrary third-party library installation.
- Analog circuit solving (SPICE), electrical protection, or thermal simulation.
- Breadboard-internal wiring (Phase 6 at the earliest).

---

## 2. Feasibility verdict

**Yes, the browser-only pipeline is feasible and has been validated end-to-end.**

Validated path:

```
Arduino C++ source
  → WASM avr-gcc (browser Worker)
  → Intel HEX
  → avr8js (CPU + timers + GPIO + USART)
  → pin transitions + serial bytes
  → UI
```

### Evidence

| Check | Result |
|---|---|
| Browser compile of Blink + Serial (Chromium, local static server) | **16.1 s** cold, 6,751-character Intel HEX |
| Compile with `@horang-corp/avr-gcc-wasm` | **~0.8–1.0 s**, 5,292–5,692-byte Blink + Serial image (5,292 with both sensor groups and `--gc-sections`) |
| Execute the compiled HEX in avr8js | Pin 13: HIGH at 0.1 ms, LOW at 500.2 ms, HIGH at 1000.3 ms |
| Serial output | `on\r\noff\r\non\r\n` |
| Compile error diagnostics | `sketch.ino:5:20: error: 'HIG' was not declared in this scope` (with `#line`) |
| Bundled library compile | Servo, Wire, SPI, DHT, Adafruit SSD1306/GFX/BusIO all compiled |
| Browser-only constraint | All selected runtime pieces run in a browser; no server compile step |

The 16.1 s figure is the **wasm-toolchains** bundle compiling the entire Arduino core from source. The `horang` package links prebuilt core objects and is roughly an order of magnitude faster. See §9 for the compiler decision.

### What was excluded after investigation

| Candidate | Why excluded |
|---|---|
| `arduino-cli` | Native Go CLI; cannot run in a browser. Reference for compile recipes only. |
| QEMU (ESP32) | Native emulator; cannot run in a browser. Reference only. |
| ESP32 | No browser-capable ESP32 emulator exists in the audited set. |
| `rp2040js` GDB TCP server | Node `net`/TCP; not browser-compatible. The core emulator is browser-compatible. |
| RP2040 code editing | `rp2040js` runs in a browser, but there is no browser-side RP2040 compiler in the selected stack. Deferred. |
| `wokwi-boards` assets | No license file; reference only, never redistributed. |
| Native GCC/binutils, Docker, server compile backends | Violate the browser-only requirement. |

---

## 3. Vendor audit

All vendor repositories live under `IOTSim/` and are **read-only**. We consume published npm packages or reference source; we do not edit vendor trees.

| Project | Version | License | Browser-runnable | Role | Notes |
|---|---|---|---|---|---|
| `avr8js` | 0.21.1 | MIT | Yes | AVR CPU/peripheral emulation | Selected. CPU, timers 0/1/2, ports B/C/D, USART0, ADC, TWI, SPI. |
| `rp2040js` | 1.4.3 | MIT | Yes, except `gdb-tcp-server` | RP2040 emulation | Deferred. Core `Simulator.execute()` is browser-compatible. |
| `@wokwi/elements` | 1.9.2 | MIT | Yes | Visual parts (Web Components) | Selected for visuals. **Visual-only**; behaviour layer is ours. |
| `monaco-editor` | 0.58.0 | MIT | Yes | Code editor | Selected. C/C++ highlighting + markers; no language server. |
| `arduino-cli` | audited | GPL-3.0 | No | Reference for Arduino build recipes | Not shipped. |
| QEMU | audited | GPL-2.0 | No | Reference for ESP32 emulation | Not shipped. |
| `wokwi-boards` | audited | **No license file** | n/a | Board artwork reference | Not redistributed. |
| `@horang-corp/avr-gcc-wasm` | 0.2.0 | GPL-3.0 (WASM GCC/binutils) | Yes | Browser AVR compiler | Selected for MVP. Licensing caveat in §9.4. |
| `begeistert/wasm-toolchains` (AVR) | 1.0.0 | GPL-3.0 | Yes | Alternative browser AVR compiler | Evaluated. Not selected: missing C++ `<new>` header, only 4 bundled libraries, 16 s cold build. Potential migration path. |

### Browser compatibility notes

- `avr8js` is pure TypeScript/JavaScript; no Node APIs in the core.
- `rp2040js` core is pure TypeScript; only the optional GDB server uses Node TCP.
- `@wokwi/elements` are custom elements; they require a DOM and `customElements`.
- Monaco uses Web Workers; Vite needs explicit `?worker` imports.
- `@horang-corp/avr-gcc-wasm` uses a module Worker and fetches WASM/assets; it needs same-origin static hosting.

---

## 4. High-level architecture

```
┌──────────────────────────────────────────────────────────────────┐
│ Main thread (React + TypeScript)                                 │
│                                                                  │
│  ┌──────────────┐  ┌────────────────────┐  ┌──────────────────┐  │
│  │ Parts palette│  │ Scene              │  │ Code editor      │  │
│  │ (drag source)│  │ DOM parts + SVG    │  │ Monaco           │  │
│  └──────────────┘  │ wires              │  └──────────────────┘  │
│                    └────────────────────┘                        │
│  ┌──────────────┐  ┌────────────────────┐  ┌──────────────────┐  │
│  │ Serial       │  │ Property inspector │  │ Toolbar          │  │
│  │ monitor      │  │                    │  │ Run/Stop/Reset   │  │
│  └──────────────┘  └────────────────────┘  └──────────────────┘  │
│                                                                  │
│  Project store (useReducer + context)  ←→  localStorage          │
└───────────────┬──────────────────────────────────┬───────────────┘
                │ postMessage                       │ compile()
                ▼                                   ▼
┌───────────────────────────────┐   ┌───────────────────────────────┐
│ Simulation Web Worker         │   │ Compiler Worker               │
│                               │   │ (horang package spawns its    │
│ avr8js CPU                    │   │  own module Worker per build) │
│ timers 0/1/2                  │   │                               │
│ ports B/C/D                   │   │ WASM avr-gcc + binutils       │
│ USART0 / ADC / TWI / SPI      │   │ → Intel HEX                   │
│ PartManager (behaviour)       │   └───────────────────────────────┘
│ 60 Hz state batcher           │
└───────────────────────────────┘
```

### Threading rules

- **CPU loop and part behaviour run in the simulation worker.** No DOM access, no React state.
- **UI runs on the main thread.** It renders only; it never executes firmware.
- **Compilation runs off the main thread.** `compile()` from the horang package already creates a dedicated module Worker per build.
- **No `SharedArrayBuffer`.** Communication is `postMessage` with structured-cloneable data. This avoids COOP/COEP headers and keeps static hosting simple.
- **Visual updates are batched at ~60 Hz.** The worker does not post one message per pin transition.

---

## 5. Project model (netlist)

The project is a versioned JSON document. It is the single source of truth for the scene, wiring, code, and part properties.

```json
{
  "schemaVersion": 1,
  "name": "Blink",
  "board": {
    "id": "uno1",
    "type": "arduino-uno",
    "x": 320,
    "y": 160,
    "rotation": 0
  },
  "parts": [
    {
      "id": "led1",
      "type": "wokwi-led",
      "x": 640,
      "y": 220,
      "rotation": 0,
      "properties": { "color": "red" }
    },
    {
      "id": "r1",
      "type": "wokwi-resistor",
      "x": 560,
      "y": 300,
      "rotation": 90,
      "properties": { "value": "220" }
    }
  ],
  "wires": [
    {
      "id": "w1",
      "from": { "part": "uno1", "pin": "13" },
      "to": { "part": "r1", "pin": "1" },
      "color": "green"
    },
    {
      "id": "w2",
      "from": { "part": "r1", "pin": "2" },
      "to": { "part": "led1", "pin": "A" },
      "color": "green"
    },
    {
      "id": "w3",
      "from": { "part": "led1", "pin": "C" },
      "to": { "part": "uno1", "pin": "GND.1" },
      "color": "black"
    }
  ],
  "sketch": "void setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(500);\n  digitalWrite(13, LOW);\n  delay(500);\n}\n"
}
```

### Rules

- IDs are unique strings. Part IDs are stable for the lifetime of the part.
- `type` is a registered part type, not a raw HTML tag.
- Pin IDs come from the visual element's `pinInfo` (`"13"`, `"GND.1"`, `"A4"`, `"A"`, `"C"`, …).
- Wires connect `{ part, pin }` endpoints. Fan-out is allowed: multiple wires may share a pin.
- No implicit junctions in the MVP. Every wire is a direct connection; a junction dot model arrives with breadboards.
- Rotation is one of `0 | 90 | 180 | 270`.
- Coordinates are scene pixels, independent of zoom.
- `schemaVersion` is mandatory. Importers reject unknown future versions and run migrations for older ones.

### Validation

Use Zod schemas (or an equivalent small validator) at every import boundary:

- unique IDs;
- known board/part types;
- pin exists on the referenced part;
- no self-wire;
- finite, bounded coordinates;
- wire endpoints reference existing parts;
- sketch size limit (e.g. 256 KiB);
- total project size limit (e.g. 2 MiB).

Invalid imports show a non-destructive error; they never partially mutate the current project.

### Nets

For simulation, wires are collapsed into electrical nets with union-find:

```
net 0: uno1.13, r1.1
net 1: r1.2, led1.A
net 2: led1.C, uno1.GND.1
```

The board pin adapter maps each Uno pin to an AVR port/bit. A part pin subscribes to its net. This keeps part behaviour independent of wire order and supports fan-out.

---

## 6. Scene, parts, and wiring UI

### Rendering approach

Use a **DOM layer for parts** and an **SVG overlay for wires**:

- Parts are `@wokwi/elements` custom elements positioned absolutely.
- Wires are SVG `<path>` elements in a full-canvas overlay.
- A single CSS transform (`translate(...) scale(...)`) handles pan/zoom for both layers.
- This preserves custom-element rendering, accessibility, and hit-testing without a canvas redraw loop.

A canvas renderer is not needed for the MVP and would duplicate the Web Components' drawing logic.

Import elements from the `@wokwi/elements` package root and let Vite tree-shake; do not deep-import internal `dist` paths. Register the elements once, wait for `customElements.whenDefined(...)`, then read each element's `pinInfo`.

### Pin coordinates

`@wokwi/elements` exposes `pinInfo` with `x`/`y` in CSS pixels at the element's natural size. For the Uno, the board is about **274 × 202 px**. A pin's scene position is:

```
local = rotate(pin.x - originX, pin.y - originY, rotation)
scene = part.position + local
```

Test this with geometry unit tests for all four rotations.

The Uno pin info includes `A4.2`/`A5.2` aliases for `A4`/`A5`, and `GND.1`/`GND.2`/`GND.3` share the `GND` prefix and are internally connected. The net builder must treat those as the same board net.

### Interactions

- **Drag from palette:** pointer down on a palette item, ghost follows pointer, drop creates a part at the scene position.
- **Move part:** drag the body; snap to a 10 px grid (configurable).
- **Wire:** pointer down on a pin hit area, drag a preview curve, release on another pin. Invalid targets are highlighted.
- **Select:** click a part or wire; Shift-click adds to selection.
- **Delete:** `Delete`/`Backspace` removes selected wires/parts and their incident wires.
- **Pan:** middle-drag or Space-drag; **zoom:** wheel with cursor anchoring.
- **Undo/redo:** command stack in Phase 2; every mutation goes through a command.

### Wire routing

MVP: cubic Bézier with horizontal/vertical control points based on pin orientation. Phase 6 can add orthogonal routing and bundle separation. Selected wires are thicker and show endpoint handles.

---

## 7. Board pin mapping

The Uno adapter maps visual pins to AVR ports:

| Uno pin | AVR port | Bit | Notes |
|---|---|---|---|
| D0 | PORTD | 0 | USART RX |
| D1 | PORTD | 1 | USART TX |
| D2 | PORTD | 2 | |
| D3 | PORTD | 3 | PWM (timer 2B) |
| D4 | PORTD | 4 | |
| D5 | PORTD | 5 | PWM (timer 0B) |
| D6 | PORTD | 6 | PWM (timer 0A) |
| D7 | PORTD | 7 | |
| D8 | PORTB | 0 | |
| D9 | PORTB | 1 | PWM (timer 1A) |
| D10 | PORTB | 2 | PWM (timer 1B), SPI SS |
| D11 | PORTB | 3 | PWM (timer 2A), SPI MOSI |
| D12 | PORTB | 4 | SPI MISO |
| D13 | PORTB | 5 | Built-in LED, SPI SCK |
| A0 | PORTC | 0 | ADC0 |
| A1 | PORTC | 1 | ADC1 |
| A2 | PORTC | 2 | ADC2 |
| A3 | PORTC | 3 | ADC3 |
| A4 | PORTC | 4 | ADC4 / SDA |
| A5 | PORTC | 5 | ADC5 / SCL |

`GND.1`/`GND.2`/`GND.3` are the same ground net. `5V`, `3V3`, `VIN`, `AREF`, and `RESET` are board rails; the MVP treats 5V/GND as ideal rails and does not model power draw.

---

## 8. Simulation engine

### AVR setup

The runner follows the verified `avr8js` demo pattern:

```ts
const cpu = new CPU(program);
new AVRTimer(cpu, timer0Config);
new AVRTimer(cpu, timer1Config);
new AVRTimer(cpu, timer2Config);
const portB = new AVRIOPort(cpu, portBConfig);
const portC = new AVRIOPort(cpu, portCConfig);
const portD = new AVRIOPort(cpu, portDConfig);
const usart = new AVRUSART(cpu, usart0Config);
```

The worker loop:

```ts
while (running) {
  for (let i = 0; i < CYCLES_PER_TICK; i++) {
    avrInstruction(cpu);
    cpu.tick();
  }
  // let the worker process messages, then continue
}
```

- `CYCLES_PER_TICK` starts at 500,000 (the demo's value) and is tuned so a tick is a few milliseconds.
- The loop yields via `setTimeout(0)`/`MessageChannel` so pause/reset/input messages are processed.
- Real-time throttling uses `cpu.cycles` and a wall-clock budget; the simulation can also run faster than real time for tests.
- `cpu.cycles` is the timestamp for pin events and part behaviour.

### Peripherals

| Peripheral | avr8js hook | Used for |
|---|---|---|
| GPIO | `AVRIOPort.addListener`, `setPin`, `pinState` | LEDs, buttons, servos, buzzers, LCD, 7-segment, NeoPixel, DHT, HC-SR04 |
| USART0 | `AVRUSART.onByteTransmit`, `onLineTransmit`, `writeByte` | Serial Monitor |
| ADC | `AVRADC.channelValues`, `onADCRead`, `completeADCRead` | Potentiometer, analog sensors |
| TWI | `AVRTWI.eventHandler` | SSD1306, I2C LCD backpack |
| SPI | `AVRSPI.onByte`, `completeTransfer` | SPI displays/sensors (Phase 4+) |
| Timers | `AVRTimer` configs, compare/PWM state | Servo pulses, PWM brightness, tone frequency |

### Pin events and part behaviour

Part behaviour lives in the worker, next to the CPU, so it sees transitions at cycle accuracy:

```ts
interface SimPart {
  attach(ctx: PartContext): void;
  onPinChange(pin: string, state: PinState, cycle: number): void;
  onBusEvent?(event: BusEvent): void;
  tick?(cycle: number): void;
  getState(): PartVisualState;
  setInput?(input: PartInput): void;
}
```

- The `PartManager` owns all parts and the net map.
- A GPIO listener fans out to every part pin on the changed net.
- Bus events are dispatched to the parts on the I2C/SPI bus.
- `getState()` returns a small serializable visual state.
- The worker batches changed states at ~60 Hz and posts one `sim:state` message.

### Input path

UI → worker messages:

- `sim:setInput` for button pressed/released, potentiometer value, etc.
- The worker updates the part and drives the corresponding board pin via `port.setPin(index, PinState.Low/High/InputPullUp)`.

### Reset / stop

- **Stop:** terminate the worker (or send `sim:stop` and await acknowledgement), clear serial/part state.
- **Reset:** recreate the CPU and parts from the same HEX; do not recompile.
- **Run after Stop:** recompile only if the sketch or wiring changed; otherwise reuse the cached HEX.

---

## 9. Compiler pipeline

### 9.1 Selected compiler for the MVP: `@horang-corp/avr-gcc-wasm@0.2.0`

Verified public API:

```ts
import { compile, SENSOR } from '@horang-corp/avr-gcc-wasm';

const result = await compile({
  source,
  sensors: [SENSOR.OLED, SENSOR.TOF],
  assetsBase: `${location.origin}/avr/`,
});

// result: {
//   hex: string;
//   flashBytes: number;
//   fitsTarget: boolean;
//   target: { mcu: 'atmega328p', board: 'arduino:avr:uno', appFlashBytes: number };
//   timings: { ... };
//   ...
// }
```

- `compile()` creates a dedicated module Worker per build and terminates it afterwards.
- `buildFirmware()` runs in the current thread/worker if already inside one.
- `SENSOR = { OLED: 'OLED', TOF: 'TOF' }`.
- Default `assetsBase` is the package location; we override it with a same-origin static path.

### 9.2 Assets

Copy from the installed package into `public/avr/`:

```
public/avr/
  tools/        # WASM compilers and binutils
  assets/
    manifest.json
    fs/         # headers, core objects, libraries
```

- Raw size: **52.7 MB** (tools 17.0 MB, assets 38.2 MB).
- Load lazily on the first **Run**; show a progress state.
- Serve with long-lived cache headers (`Cache-Control: public, max-age=31536000, immutable`).
- Do not block first paint on compiler assets.

### 9.3 Source preparation and diagnostics

The compiler expects full C++ with `Arduino.h`. Wrap the user's sketch:

```cpp
#include <Arduino.h>
#line 1 "sketch.ino"
<user source>
```

`#line` is verified to make GCC diagnostics point at user line numbers:

```
sketch.ino:5:20: error: 'HIG' was not declared in this scope
```

The `.ino` language allows calling a function before its definition. Arduino's builder generates forward prototypes. The horang package does **not** do this automatically. Phase 3 adds a small preprocessor:

1. Mask comments and string/char literals.
2. Scan top-level function definitions at brace depth 0.
3. Insert prototypes after the includes, skipping `setup`/`loop`.
4. Insert `#line` so diagnostics still map to the original lines.

Until that pass lands, document the limitation and rely on the compiler diagnostic. The MVP Blink sketch does not need prototypes.

### 9.4 Diagnostics parsing

`compile()` does not abort cleanly on `cc1plus` errors. It proceeds to assembly/link and rejects with an error whose message includes the compiler stderr and a misleading linker failure such as:

```
avr-ld did not produce /build/HorangFirmware.elf
[cc1plus] sketch.ino:5:20: error: 'HIG' was not declared in this scope
[avr-ld] undefined reference to `setup'
```

Parser rules:

1. Extract all `[cc1plus]` lines.
2. Match `sketch\.ino:(\d+):(\d+):\s*(error|warning|note):\s*(.*)`.
3. If at least one `cc1plus` error exists, **suppress** downstream `[avr-ld]` undefined `setup`/`loop` noise.
4. Map to Monaco markers (`monaco.editor.setModelMarkers`).
5. If no source diagnostic exists, show the linker error as a project-level error.

Also handle:

- missing header (`fatal error: ...: No such file or directory`) → editor marker at the `#include` line;
- flash overflow (`fitsTarget === false`) → banner with `flashBytes` and the 32,256-byte budget;
- worker crash/timeout → retry once, then show a non-blocking error.

### 9.5 Library support

The package bundles prebuilt objects and headers for:

| Library | Supported | Notes |
|---|---|---|
| `Servo` | Yes | Verified compile |
| `Wire` | Yes | Verified compile |
| `SPI` | Yes | Verified compile |
| `EEPROM` | Yes | Core |
| `DHT` | Yes | Verified compile |
| `Adafruit BMP085` | Yes | Bundled |
| `Adafruit BusIO` | Yes | Dependency of GFX/SSD1306 |
| `Adafruit GFX` | Yes | Bundled |
| `Adafruit SSD1306` | Yes | Verified compile with `SENSOR.OLED` |
| `Adafruit Unified Sensor` | Yes | Bundled |
| `VL53L0X` | Yes | Verified compile with `SENSOR.TOF` |
| `Firmata` | Yes | Bundled |
| `LiquidCrystal` | **No** | Header absent; fatal error |
| `Adafruit_NeoPixel` | **No** | Header absent; fatal error |
| `Stepper`, `IRremote`, `SD`, `RTClib` | **No** | Not bundled |

Always pass `sensors: [SENSOR.OLED, SENSOR.TOF]` so all object groups are linkable. `--gc-sections` removes unused code; verified sizes:

- Blink with both flags: 5,292 bytes.
- SSD1306 sketch with both flags: 16,426 bytes.

Unsupported `#include`s produce a clear editor error. The MVP does **not** install arbitrary libraries.

### 9.6 Alternative evaluated: `begeistert/wasm-toolchains` AVR 1.0.0

This is a GPL-3.0 repository with real build scripts and a browser orchestrator. It was validated in Chromium:

- Compiles Blink to a 6,751-character HEX in **16.1 s** cold.
- The HEX runs correctly in avr8js.
- Ships only **EEPROM, SPI, SoftwareSerial, Wire**.
- As of AVR 1.0.0, the bundle is missing the C++ `<new>` header, so `new.cpp` in the Arduino core fails; the pipeline silently swallows `cc1plus` errors and only surfaces linker noise.
- Raw bundle: 102.4 MiB; README reports ~31 MB brotli ship size.

It is a credible **future migration path** once the header set is completed and core objects are prebuilt, but it is not the MVP choice.

### 9.7 Compiler adapter

Keep the compiler behind an interface:

```ts
interface FirmwareCompiler {
  compile(req: {
    source: string;
    board: 'uno';
    libraries: string[];
  }): Promise<{
    hex: string;
    flashBytes: number;
    fitsTarget: boolean;
    diagnostics: CompilerDiagnostic[];
  }>;
}
```

`HorangCompiler` implements it for the MVP. A future `WasmToolchainsCompiler` can be added without touching the UI or simulation worker. This also keeps the GPL-sensitive code at one boundary.

### 9.8 Licensing gate (important)

The WASM GCC/binutils inside `@horang-corp/avr-gcc-wasm` are **GPLv3**. The package's `THIRD_PARTY_NOTICES.md` requires corresponding source/build scripts for public distribution, but the upstream package publishes only `scripts/prepare-assets.mjs`, not the WASM toolchain build scripts. The package's own JS glue license is also unclear.

Consequences:

- **Local/private use:** acceptable; GPL obligations are not triggered by private use.
- **Public deployment:** **blocked** until one of these is true:
  1. the compiler's corresponding source and build scripts are published and offered to users;
  2. the project switches to a toolchain with a complete source distribution (e.g. a fixed `wasm-toolchains` bundle);
  3. legal review confirms an arm's-length distribution model that satisfies GPLv3.

Running the compiler as a separate WASM module behind a data interface is good architecture, but it is **not by itself** a GPL compliance strategy. Do not publicly deploy GPL binaries without corresponding source.

---

## 10. Part behaviour layer

`@wokwi/elements` only draws parts. Every electrical/behavioural model is ours.

### MVP / Phase 3

| Part | Visual element | Behaviour |
|---|---|---|
| LED | `wokwi-led` | Read net state; `value` on/off; `brightness` from PWM duty; `color` from property. |
| Resistor | `wokwi-resistor` | Value in ohms; used for LED current calculation and display only. |
| Button | `wokwi-pushbutton` | Debounced press; drives net low/high; supports `pressed` and `button-press`/`button-release`. |
| Board LED | Uno element | Mirror D13. |

### Phase 4

| Part | Visual element | Behaviour |
|---|---|---|
| Potentiometer | `wokwi-potentiometer` | 0–100 → ADC 0–1023 on the connected analog pin; `value`/`input`. |
| Servo | `wokwi-servo` | Measure 50 Hz pulse width (1–2 ms) → 0–180°; `angle`. |
| Buzzer | `wokwi-buzzer` | Detect toggling; estimate frequency; `hasSignal`. |
| LCD1602 | `wokwi-lcd1602` | HD44780 4/8-bit parallel or PCF8574 I2C backpack; `characters`; `pins: 'full' | 'i2c'`. |
| 7-segment | `wokwi-7segment` | Segment multiplexing; `values`. |
| NeoPixel | `wokwi-neopixel` | Decode WS2812 800 kHz pulse train; `r`, `g`, `b`. |
| SSD1306 | `wokwi-ssd1306` | I2C command/data stream → 128×64 framebuffer → `imageData`; `redraw()`. |
| DHT22 | `wokwi-dht22` | Single-wire timing protocol; temperature/humidity. |
| HC-SR04 | `wokwi-hc-sr04` | Trigger pulse → echo pulse proportional to distance. |

### Fidelity rules

- Part models are **behavioural**, not SPICE. Document this in the UI.
- LED current is computed from the driving voltage, resistor, and forward voltage; brightness is clamped.
- Unconnected pins are floating; input pins without a driver read `PinState.Input` (or pull-up if enabled).
- Output-to-output conflicts are flagged as warnings, not simulated as shorts.
- Analog inputs are 10-bit (`0..1023`) unless the sketch changes the reference.
- Timing-sensitive parts (DHT, NeoPixel, servo) are tested against recorded pin traces.

### Implementation notes / risks

- **PWM brightness:** avr8js exposes timer compare state. If a reliable duty callback is unavailable, integrate pin-high time per 60 Hz frame from port transitions.
- **Servo:** measure pulse width from pin transitions with `cpu.cycles`; 16 MHz → 62.5 ns per cycle, enough for 1–2 ms pulses.
- **I2C:** implement a small TWI state machine; `AVRTWI.eventHandler` receives start/stop/address/data events. SSD1306 and I2C LCD share the bus.
- **SPI:** `AVRSPI.onByte`/`completeTransfer`; used by SPI displays later.
- **NeoPixel:** WS2812 bit periods are ~1.25 µs; avr8js port events carry cycle timestamps, so decoding is feasible but CPU-heavy. Profile before enabling in large strings.

---

## 11. Persistence and sharing

### MVP

- Autosave the project JSON to `localStorage` under `iotsim.project.v1` (debounced 500 ms).
- Restore on load; if the schema is older, migrate; if invalid, show a recovery dialog and keep a backup key.
- **Export JSON** downloads the project.
- **Import JSON** validates before replacing the current project.
- Example projects are bundled JSON files (Blink, button+LED, servo sweep, LCD hello, DHT serial, SSD1306).

### Later

- Share links: compress the project JSON and put it in the URL fragment (`#p=...`). No server needed; fragment is not sent to the host.
- Named projects / project list: `localStorage` keys or IndexedDB if projects grow.
- No accounts, no cloud sync in the MVP.

---

## 12. Security

- **Sketch text is untrusted data.** It is passed as a string to the compiler worker; it is never interpolated into shell commands, `eval`, or HTML.
- **No shell.** The browser compiler takes an options object; there is no command line to inject.
- **Worker isolation.** CPU execution and compilation run off the main thread. A runaway sketch cannot freeze the UI indefinitely; the worker yields per cycle budget and can be terminated.
- **Import validation.** Zod schemas, size limits, unique IDs, known part types, and bounded coordinates. Reject rather than partially apply.
- **No remote code/assets.** Compiler assets are same-origin static files. No CDN scripts at runtime.
- **CSP.** Serve with a restrictive policy; Monaco and WASM need careful directives:
  - `script-src 'self' 'wasm-unsafe-eval'`;
  - `worker-src 'self' blob:`;
  - `style-src 'self' 'unsafe-inline'` (Monaco injects styles);
  - `img-src 'self' data: blob:`.
- **Dependency hygiene.** Pin versions, commit the lockfile, run `npm audit`, and keep the GPL compiler at a single adapter boundary.
- **Resource limits.** Max sketch 256 KiB, max project 2 MiB, max parts 200, max wires 500 (adjust after profiling). Compiler timeout (e.g. 30 s) with a clear error.

---

## 13. Testing strategy

### Unit tests (Vitest)

- Netlist schema validation and migrations.
- Union-find net building, fan-out, GND aliases, A4/A5 aliases.
- Pin coordinate transforms for 0/90/180/270.
- Diagnostics parser: `[cc1plus]` extraction, line/column mapping, linker-noise suppression.
- `.ino` prototype generation: comments/strings, nested braces, `setup`/`loop` skipping.
- Part behaviour with synthetic pin traces: LED, resistor, button, potentiometer, servo, 7-segment.

### Integration tests (Node)

- Compile the Blink fixture with the compiler adapter.
- Load the HEX into avr8js with the same CPU/timer/port/USART setup as the worker.
- Run 20,000,000 cycles.
- Assert pin 13 transitions at ~0, ~500, ~1000 ms and serial `on\r\noff\r\non\r\n`.
- Compile a deliberately broken sketch and assert a diagnostic at the expected `sketch.ino` line.

This is the exact spike that validated the architecture; promote it to a regression test.

### Browser smoke tests (Playwright, Phase 3+)

- Load the app, drag Uno + LED + resistor, wire pin 13, paste Blink, Run.
- Wait for compile success, assert the LED element's `value` changes over time.
- Introduce a syntax error, assert a Monaco marker at the right line.
- Reload, assert the project is restored.

### Build gates

```
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint
npm run test        # Vitest
npm run build       # Vite production build
npm run test:e2e    # Playwright (Phase 3+)
```

No phase is complete until typecheck, lint, unit tests, and build pass.

### Performance budgets

- First paint: < 2 s on a mid-range laptop, without compiler assets.
- Compiler assets: lazy, cached; show progress; do not block the canvas.
- Warm compile (horang): < 2 s for Blink-sized sketches.
- Simulation: 60 UI updates/s; CPU budget tuned so the UI stays responsive.
- Project load: < 300 ms for a 50-part project.

---

## 14. Phases

### Phase 1 — Foundation

- Vite + React + TypeScript strict.
- App shell: palette, canvas, inspector, editor, console, toolbar.
- Monaco with C++ highlighting and a sample sketch.
- Project store, schema, localStorage autosave, JSON import/export.
- No simulation yet.

**Exit:** app builds, loads, edits, saves, restores; typecheck/lint/tests pass.

### Phase 2 — Wiring

- Drag/drop Uno, LED, resistor, button.
- Pin hit-testing, wire drawing, selection, deletion, pan/zoom.
- Property inspector (LED color, resistor value, button mode).
- Netlist validation and net building.
- Undo/redo for add/move/delete/wire.

**Exit:** can build the Blink circuit visually and save/load it.

### Phase 3 — AVR end-to-end (MVP)

- Compiler adapter + horang assets in `public/avr/`.
- `.ino` prelude, prototype pass, diagnostics parser, Monaco markers.
- Simulation worker with avr8js CPU/timers/ports/USART.
- LED + resistor + button behaviour.
- Run/Stop/Reset, Serial Monitor, flash usage banner.
- Integration test: compile Blink → run → assert toggles/serial.
- Browser smoke test.

**Exit:** the MVP definition of done in §1 is met.

### Phase 4 — More parts

- Potentiometer, servo, buzzer, LCD1602, 7-segment, NeoPixel, SSD1306, DHT22, HC-SR04.
- ADC, TWI, SPI, and timing-sensitive part models.
- Library matrix and clear unsupported-library errors.
- Example projects for each part.

**Exit:** each part has a working example and a behaviour test.

### Phase 5 — RP2040 (optional / deferred)

- `rp2040js` core integration for precompiled UF2 only, or defer entirely.
- No code editing until a browser RP2040 compiler is selected and validated.
- Document the limitation prominently.

**Exit:** either a working UF2 runner or an explicit “not supported” decision.

### Phase 6 — Polish

- Share links, example gallery, onboarding.
- Orthogonal wire routing, breadboard/junctions, copy/paste, multi-select.
- Performance profiling, memory limits, accessibility, keyboard shortcuts.
- NOTICE/credits page, license audit, public-deployment checklist.

### Phase 7 — ESP32

**Excluded.** Revisit only if a browser-capable ESP32 emulator becomes available and the compiler story is resolved.

---

## 15. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| GPL compiler source compliance | High | High | Local/private MVP only; gate public deployment; keep compiler behind adapter; plan migration to a source-complete toolchain. |
| horang package abandonment / API change | Medium | High | Pin exact version; vendor assets in `public/avr/`; adapter isolates the API; keep a tested fallback. |
| Missing libraries (LCD, NeoPixel) | High | Medium | Fixed matrix + clear errors; Phase 4 can add minimal compatible implementations or migrate compiler; do not promise arbitrary libraries. |
| `@wokwi/elements` are visual-only | High | Medium | Budget real effort for the behaviour layer; test each part against recorded traces. |
| Compile latency / 52.7 MB assets | Medium | Medium | Lazy load, cache, progress UI, warm worker; measure on slow networks. |
| Browser memory (WASM + 52 MB assets + simulation) | Medium | Medium | Terminate compile workers after build; avoid duplicate caches; test on 4 GB devices. |
| Pin geometry/rotation bugs | Medium | Low | Unit tests for transforms; visual regression screenshots. |
| Simulation fidelity limits | Medium | Medium | Document behavioural models; do not claim SPICE accuracy; test against real sketches. |
| `wokwi-boards` unlicensed | Low | High | Reference only; never copy assets into the repo or build. |
| RP2040 compiler gap | High | Medium | Defer code editing; optional UF2-only path; state the limitation. |
| Monaco bundle size | Medium | Low | Lazy-load the editor chunk; only load C++ language support. |

---

## 16. Open questions for approval

1. **Compiler licensing:** approve `@horang-corp/avr-gcc-wasm` for the local/private MVP, with public deployment blocked until GPL corresponding-source is resolved? Or make the project GPL-3.0/source-available now, or invest in a source-complete `wasm-toolchains` bundle before Phase 3?
   - **Recommendation:** horang for the MVP; gate public release; keep the adapter.
2. **MVP scope:** confirm Uno-only, with LED + resistor + button + Serial in Phase 3, and LCD/NeoPixel/Servo in Phase 4.
   - **Recommendation:** yes.
3. **Compiler download:** accept a lazy-loaded ~52.7 MB compiler asset set (horang)?
   - **Recommendation:** yes; show a one-time progress state and cache aggressively.
4. **No backend:** confirm all project data stays in the browser (`localStorage` + JSON files), with no accounts or cloud sync in the MVP.
   - **Recommendation:** yes.
5. **Fixed library set:** accept the bundled library matrix, with unsupported libraries producing a clear error, and no arbitrary library installation in the MVP.
   - **Recommendation:** yes; revisit in Phase 4/6.
6. **Project license:** MIT for our application code, with third-party notices and a GPL gate for the compiler?
   - **Recommendation:** MIT for our code; do not ship GPL binaries publicly until compliance is resolved.
7. **Target browsers:** latest Chrome/Edge/Firefox and Safari 16+?
   - **Recommendation:** yes; test Chromium first, then Firefox/Safari.

---

## 17. Definition of done (MVP)

- [ ] Uno + LED + resistor can be dragged onto the canvas.
- [ ] Pins can be wired; wires can be selected and deleted.
- [ ] Blink can be pasted into Monaco and compiled in the browser.
- [ ] Compile errors appear as Monaco markers on the correct `sketch.ino` line.
- [ ] Run executes the real HEX in avr8js.
- [ ] The LED blinks at 500 ms intervals.
- [ ] The Serial Monitor shows `on`/`off` output.
- [ ] Stop/Reset work without reloading the page.
- [ ] The project survives reload and JSON export/import.
- [ ] Typecheck, lint, unit tests, integration test, and production build pass.
- [ ] `NOTICE.md`/credits page lists every third-party project and license.
- [ ] No GPL binary is publicly deployed without corresponding source.

---

## 18. Credits and licenses

| Component | License | How we use it |
|---|---|---|
| `avr8js` | MIT | Runtime dependency |
| `rp2040js` | MIT | Deferred runtime dependency |
| `@wokwi/elements` | MIT | Runtime dependency (visuals) |
| `monaco-editor` | MIT | Runtime dependency (editor) |
| `@horang-corp/avr-gcc-wasm` | GPL-3.0 (WASM GCC/binutils) | Compiler, isolated behind adapter; public distribution gated |
| Arduino core / bundled libraries | LGPL-2.1 / BSD / MIT | Compiled into user firmware, not linked into our app |
| `arduino-cli` | GPL-3.0 | Reference only; not shipped |
| QEMU | GPL-2.0 | Reference only; not shipped |
| `wokwi-boards` | No license | Reference only; not redistributed |

The app should include a **Credits / Licenses** page listing the above, with links to upstream sources and the full license texts. If the compiler is distributed, the page must also link to its corresponding source and build instructions.

---

## Appendix A — Verified APIs

### avr8js 0.21.1

```ts
import {
  CPU,
  avrInstruction,
  AVRIOPort,
  AVRTimer,
  AVRUSART,
  AVRADC,
  AVRTWI,
  AVRSPI,
  PinState,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  usart0Config,
  adcConfig,
  twiConfig,
  spiConfig,
} from 'avr8js';

const cpu = new CPU(program);          // program: Uint16Array
avrInstruction(cpu);
cpu.tick();
cpu.cycles;                            // cycle counter

const port = new AVRIOPort(cpu, portBConfig);
port.addListener((newValue: number, oldValue: number) => {});
port.setPin(index, PinState.High);
port.pinState(index);                  // PinState

const usart = new AVRUSART(cpu, usart0Config);
usart.onByteTransmit = (byte: number) => {};
usart.onLineTransmit = (line: string) => {};
usart.writeByte(byte);
```

`PinState` values: `Low = 0`, `High = 1`, `Input = 2`, `InputPullUp = 3`.

### @wokwi/elements 1.9.2

```ts
interface ElementPin {
  name: string;
  x: number;
  y: number;
  signals: PinSignalInfo[];
  number?: number;
  description?: string;
  noBreadboard?: boolean;
}
```

Uno `pinInfo` coordinates are CSS pixels at natural size (~274 × 202 px). `A4.2`/`A5.2` alias `A4`/`A5`; `GND.1`/`GND.2`/`GND.3` share the `GND` prefix.

Visual properties used:

- `wokwi-led`: `value`, `brightness`, `color`
- `wokwi-resistor`: `value`
- `wokwi-pushbutton`: `pressed`, `button-press`, `button-release`
- `wokwi-servo`: `angle`
- `wokwi-potentiometer`: `value`, `input`
- `wokwi-buzzer`: `hasSignal`
- `wokwi-7segment`: `values`
- `wokwi-lcd1602`: `characters`, `pins: 'full' | 'i2c'`
- `wokwi-neopixel`: `r`, `g`, `b`
- `wokwi-ssd1306`: `imageData`, `redraw()`

### @horang-corp/avr-gcc-wasm 0.2.0

```ts
import { compile, buildFirmware, SENSOR, setAssetsBase } from '@horang-corp/avr-gcc-wasm';

const result = await compile({
  source: string,
  sensors?: string[],
  assetsBase?: string | URL,
});

// result.hex: string
// result.flashBytes: number
// result.fitsTarget: boolean
// result.target: { mcu: 'atmega328p', board: 'arduino:avr:uno', appFlashBytes: number }
// result.timings: { ... }
```

### Monaco + Vite

```ts
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';

self.MonacoEnvironment = {
  getWorker: () => new editorWorker(),
};
```

C++ syntax highlighting is provided by the basic-languages C++ contribution; diagnostics are set with `monaco.editor.setModelMarkers`. There is no C++ IntelliSense/language server.

---

## Appendix B — Uno pin map

| Visual pin | Port | Bit | Alternate function |
|---|---|---|---|
| D0 | D | 0 | RX |
| D1 | D | 1 | TX |
| D2 | D | 2 | |
| D3 | D | 3 | PWM |
| D4 | D | 4 | |
| D5 | D | 5 | PWM |
| D6 | D | 6 | PWM |
| D7 | D | 7 | |
| D8 | B | 0 | |
| D9 | B | 1 | PWM |
| D10 | B | 2 | PWM / SS |
| D11 | B | 3 | PWM / MOSI |
| D12 | B | 4 | MISO |
| D13 | B | 5 | SCK / built-in LED |
| A0 | C | 0 | ADC0 |
| A1 | C | 1 | ADC1 |
| A2 | C | 2 | ADC2 |
| A3 | C | 3 | ADC3 |
| A4 | C | 4 | ADC4 / SDA |
| A5 | C | 5 | ADC5 / SCL |

---

## Appendix C — Supported library matrix

| Header | Available | Group |
|---|---|---|
| `Arduino.h` | Yes | Core |
| `Servo.h` | Yes | Servo |
| `Wire.h` | Yes | Wire |
| `SPI.h` | Yes | SPI |
| `EEPROM.h` | Yes | EEPROM |
| `DHT.h` | Yes | DHT |
| `Adafruit_BMP085.h` | Yes | BMP085 |
| `Adafruit_BusIO_Register.h` | Yes | BusIO |
| `Adafruit_GFX.h` | Yes | GFX |
| `Adafruit_SSD1306.h` | Yes | SSD1306 (OLED group) |
| `Adafruit_Sensor.h` | Yes | Unified Sensor |
| `VL53L0X.h` | Yes | VL53L0X (TOF group) |
| `Firmata.h` | Yes | Firmata |
| `LiquidCrystal.h` | **No** | Not bundled |
| `Adafruit_NeoPixel.h` | **No** | Not bundled |
| `Stepper.h` | **No** | Not bundled |
| `IRremote.h` | **No** | Not bundled |
| `SD.h` | **No** | Not bundled |
| `RTClib.h` | **No** | Not bundled |

**Rule:** always compile with `sensors: [SENSOR.OLED, SENSOR.TOF]`; unused object code is removed by `--gc-sections`.

---

## Appendix D — Spike artifacts

The Step 0 validation used temporary files outside the project:

- `C:\Users\saini\AppData\Local\Temp\opencode\avrwasm\` — horang package + compile tests.
- `C:\Users\saini\AppData\Local\Temp\opencode\avr8js-test\` — avr8js runner + `test-wasmtc.mjs`.
- `C:\Users\saini\AppData\Local\Temp\opencode\wasmtc\` — wasm-toolchains bundle + browser test page.

These are not part of the repository and can be deleted. The architecture above does not depend on the temporary servers.
