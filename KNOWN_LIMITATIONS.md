# Known limitations

The simulator is deliberately browser-only: no server, no `arduino-cli`, no QEMU, and only
AVR (Uno / ATmega328P) targets. Everything below is tracked so the scope stays explicit.

## Parts and electronics

- **106 part definitions ship in the palette**, but they are not all simulated to the same
  depth. Every part carries a fidelity badge:
  - **S — simulated**: the part reacts to real firmware — LEDs, RGB LED, pushbutton, slide
    switch, DIP switch, potentiometer, analog joystick, membrane keypad, buzzer, servo,
    relay contacts, LED bar, 7-segment, LCD1602, the NeoPixel family, DC motor, traffic
    light, HC-SR04, DHT22, analogue/digital sensor boards, and the heart-rate pulse model.
  - **V — visual model**: the part renders and its pins can be wired, but there is no
    protocol or electrical model behind it (I²C/SPI sensor boards, RFID, radios, OLED/TFT
    panels, motor drivers, power modules …). Each one's note in the inspector states exactly
    what is missing.
- **No full circuit solving.** Nets merge electrical nodes and the simulator knows a handful of
  component models, but there is no current, voltage-drop, or short-circuit model.
  - **Resistors** are modelled as *bias* elements: a resistor whose other end sits on a power
    rail becomes a pull-up or pull-down for that net (and no longer shorts the rail), while a
    resistor in the middle of a chain stays a conducting link. The pull-up/pull-down value is
    used for the divider voltage and for the input's resting level.
  - **LED brightness** follows the sampled PWM duty cycle of the driving pin, so
    `analogWrite(pin, 128)` is visibly half-lit. Reverse-wired LEDs stay dark.
  - A wire that shorts `5V` to `GND` is reported by the wiring checks, but the simulator does
    not trip a breaker or brown out.
- **Sensor "physics" are properties.** Light level, temperature, humidity, distance, knob
  angle, etc. are inspector values; `analogRead()` maps them to ADC counts through the
  emulated AVR ADC, but the underlying quantity is what you set, not a circuit computation.
- **Power rails are logic levels only.** `5V`/`3.3V`/`VIN` are treated as high nets; the
  simulator does not source current from them, so an LED lights only when a GPIO is in the
  path.

## Peripherals and firmware

- **Supported by the emulator:** GPIO, external and pin-change interrupts, Timer0/1/2,
  USART0 serial output, the ADC (`analogRead`), `millis`/`micros` timing, and EEPROM.
- **I²C, SPI and 1-Wire buses are not protocol-modelled.** Those libraries compile, but only
  the parts listed above respond to wiring: DHT22 (single-wire timing), HC-SR04 (trigger/
  echo pulse timing), LCD1602 (parallel GPIO watch, including the cursor, blink and custom
  CGRAM glyphs), NeoPixel (bit-banged timing), servo (PWM capture) and buzzer (edge
  frequency). A `Wire.transferTo(bmp280)`-style sketch will hang or read garbage, matching
  the "visual model" badge on those parts.
- **Serial is output-only.** The monitor shows what the sketch prints; there is no input box
  and `Serial.available()` always returns 0.
- **Single board.** One Uno per project; no Mega/Nano variants, no ESP targets, no
  multi-board networks.
- **Libraries bundled in the compiler image:** `Servo`, DHT sensor library, Adafruit
  SSD1306 + GFX + BusIO + Unified Sensor, `Firmata`, `VL53L0X`, BMP085.
- **Libraries vendored into the compiler image:** `LiquidCrystal`, `LiquidCrystal_I2C`,
  `Adafruit_NeoPixel`, `Keypad`, `Stepper`, `SoftwareSerial`, `EEPROM` and `IRremote`.
  A plain `#include <Library.h>` is enough to pull them in — the compiler appends the
  library sources to the sketch automatically. `npm run verify:libraries` compiles one
  tiny sketch per library and checks that it still fits into the Uno's flash. Any other
  library fails with a normal compile error on the `#include` line.
  - `IRremote` is a best-effort integration: it is split into one translation unit per
    protocol upstream, so the whole protocol set is compiled in and the library reserves a
    lot of flash and RAM. There is no IR emitter or receiver part in the catalogue yet,
    so an IR sketch compiles and runs but has nothing to talk to.
  - The vendored `EEPROM` is IOTSim's own small implementation, because the avr-libc
    runtime in the compiler image ships no `eeprom_read_byte` / `eeprom_write_byte`.

## Browsing screens

- **"All parts" is a still life, not a running bench.** Every card renders the same Wokwi
  element (or the same PCB face) the bench uses, at rest, with default properties — screens
  are filled with a fixed test pattern so they are not blank rectangles, but nothing on that
  page is wired, powered or simulated. Selecting a card shows pins, inspector defaults and
  the part's model status; "Add to bench" is the only way a part leaves the page.
- **Samples are ordinary projects, not embedded demos.** Each of the 213 samples carries its
  own Uno, parts, wires and sketch; "Open on bench" replaces the current bench after a
  confirmation. The sketch is verified to compile and fit the Uno's flash by
  `npm run verify:samples`, but a sample is only simulated after you press Run on the bench.
- **The catalogue preview cannot show live simulation state.** Sensor readings, LED PWM and
  motor motion on the bench come from the running firmware; gallery previews stay at the
  definition's defaults.

## Editor and workflow

- **No undo/redo** on the canvas (the Monaco editor keeps its own undo).
- **Wires are fixed curves** — delete and redraw to reroute; parts do not rotate.
- **No zoom.** The bench is a fixed 1400×900 surface inside a scrollable viewport.
- **No collaboration, sharing links, or cloud save.** Projects live in `localStorage` and
  JSON export/import files. If the stored project ever fails to validate, the untouched copy
  is kept under a second key and the banner offers to restore it.
- **Structural edits stop the simulation.** Adding/removing parts or wires halts a run;
  part *properties* can be changed live from the inspector while it runs. Editing the sketch
  while a build is in flight cancels that build, so a stale binary never starts.
- **The wiring checks are advisory.** They spot a `5V`/`GND` short, a module without power or
  ground, and a wire that points at a pin that no longer exists — but they do not know every
  pin a part needs, so a clean report is not a guarantee that a circuit is correct.

## Toolchain

- **First Run downloads ~53 MB** of compiler assets, cached by the browser for 24 h. There
  is a progress indicator but no resumable/offline bundle yet.
- **Compilation is a single in-worker avr-gcc invocation**, not `arduino-cli`: no board
  variants, no `build_flags` UI, and library discovery limited to the bundled set.
- **Flash budget is 32,256 bytes** (Uno application area); larger sketches are rejected
  after linking rather than warned about during editing.
- **A build can be cancelled** while it is compiling, but the compiler worker is not
  interrupted mid-GCC — it is discarded when it returns.
- **Timing fidelity is model-level.** Sub-microsecond bit-banging outside the modelled
  parts (custom protocols, DMA-style tricks) is not guaranteed; the emulator runs close to
  wall-clock speed but drops to host scheduling under load. The clock advances by AVR
  *cycles*, so multi-cycle instructions cost what they cost on hardware.
