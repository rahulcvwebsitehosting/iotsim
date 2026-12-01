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
- **No circuit solving.** Nets merge electrical nodes, resistors are ideal conductors, and
  there is no current, voltage-drop, or short-circuit model. LED brightness follows the
  sampled PWM duty cycle of the driving pin, and reverse-wired LEDs simply stay dark.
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
  echo pulse timing), LCD1602 (parallel GPIO watch), NeoPixel (bit-banged timing), servo
  (PWM capture) and buzzer (edge frequency). A `Wire.transferTo(bmp280)`-style sketch will
  hang or read garbage, matching the "visual model" badge on those parts.
- **Serial is output-only.** The monitor shows what the sketch prints; there is no input box
  and `Serial.available()` always returns 0.
- **Single board.** One Uno per project; no Mega/Nano variants, no ESP targets, no
  multi-board networks.
- **Libraries bundled in the compiler image:** `Servo`, DHT sensor library, Adafruit
  SSD1306 + GFX + BusIO + Unified Sensor, `Firmata`, `VL53L0X`, BMP085. Anything else
  fails with a normal compile error on the `#include` line.

## Editor and workflow

- **No undo/redo** on the canvas (the Monaco editor keeps its own undo).
- **Wires are fixed curves** — delete and redraw to reroute; parts do not rotate.
- **No zoom.** The bench is a fixed 1400×900 surface inside a scrollable viewport.
- **No collaboration, sharing links, or cloud save.** Projects live in `localStorage` and
  JSON export/import files.
- **Structural edits stop the simulation.** Adding/removing parts or wires halts a run;
  part *properties* can be changed live from the inspector while it runs.

## Toolchain

- **First Run downloads ~53 MB** of compiler assets, cached by the browser for 24 h. There
  is a progress indicator but no resumable/offline bundle yet.
- **Compilation is a single in-worker avr-gcc invocation**, not `arduino-cli`: no board
  variants, no `build_flags` UI, and library discovery limited to the bundled set.
- **Flash budget is 32,256 bytes** (Uno application area); larger sketches are rejected
  after linking rather than warned about during editing.
- **Timing fidelity is model-level.** Sub-microsecond bit-banging outside the modelled
  parts (custom protocols, DMA-style tricks) is not guaranteed; the emulator runs close to
  wall-clock speed but drops to host scheduling under load.
