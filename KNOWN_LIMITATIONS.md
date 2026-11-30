# Known limitations

This is an MVP. Everything below is intentionally unimplemented and tracked here so the scope
is explicit.

## Parts and electronics

- **Parts available:** Arduino Uno, LED, resistor, pushbutton only. No servos, motors, LCDs,
  buzzers, potentiometers, photoresistors, temperature sensors, HC-SR04, shift registers, or
  breadboards.
- **Resistors are ideal conductors** for netlist purposes: they merge nodes but do not model
  voltage drop or current. LED brightness is driven by the pin state, not by circuit analysis,
  so wiring an LED directly to 5 V looks the same as wiring it through 220 Ω.
- **No analog simulation.** `analogRead()` returns whatever static external level the netlist
  provides (floating inputs default HIGH for `INPUT_PULLUP` semantics); there is no voltage
  divider maths and no sensor models.
- **No power rails as sources.** `5V`/`3V3`/`VIN` pins are recognised for wiring but the
  simulator does not source current from them; LEDs are driven from GPIO pins only.
- **No short-circuit or polarity protection.** Reverse-wiring an LED simply won't light it.

## Peripherals and firmware

- **GPIO, `millis`/`delay`, Timer0/1/2, and USART0 serial are supported.** Other peripherals
  (SPI, I2C/TWI, ADC conversion, pin-change interrupts, watchdog, brown-out) are not wired up,
  so sketches relying on them will misbehave or hang.
- **Serial is output-only.** The monitor shows what the sketch prints; there is no input box
  and `Serial.available()`/`Serial.read()` never receive data.
- **Single board.** One Uno per project; no multi-board or network simulation.
- **No libraries.** Only what the bundled Arduino core provides (no `LiquidCrystal`,
  `Servo`, `Wire`, …). Missing headers produce a normal compile error mapped to the include line.

## Editor and workflow

- **No undo/redo** for canvas operations (the code editor has its own undo).
- **No wire dragging** — wires are straight bezier curves between pins; delete and re-create
  to change a connection. Part rotation is not implemented.
- **No zoom/pan** on the canvas (fixed 1400×900 scrollable surface).
- **No collaboration, sharing links, or cloud save** — projects live in `localStorage` and
  JSON export/import files.
- **One simulation at a time.** Editing parts while running stops the simulation.

## Toolchain

- **First Run downloads ~53 MB** of compiler assets (browser-cached afterwards). There is a
  progress message but no resumable/offline packaging yet.
- **Sketches are compiled as C++ with the Arduino prelude**, not through `arduino-cli`, so
  board-specific `#ifdef` behaviour and the full library ecosystem are absent.
- **Flash budget is 32,256 bytes** (Uno application area); larger sketches are rejected after
  linking rather than warned about during editing.
