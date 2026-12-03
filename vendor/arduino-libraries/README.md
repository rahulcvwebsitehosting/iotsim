# Vendored Arduino libraries

These libraries are vendored into the IOTSim repository so that the
browser-only AVR compiler can resolve ordinary `#include <Library.h>`
directives. The sources are copied from upstream. Two of them are not
byte-identical to upstream: `EEPROM` is an original IOTSim implementation and
`IRremote` carries a one-line patch that upstream itself documents (see
below).

`scripts/copy-compiler-assets.mjs` copies every `.h` / `.cpp` file in this
tree into `public/avr/assets/fs/arduino/core/` and registers the resulting
virtual paths in `public/avr/assets/manifest.json` under `headerFiles`.
The compiler therefore finds them through its existing
`-I /arduino/core` include directory. No runtime network access is
involved: everything is bundled with the app.

Each library is compiled into the single sketch translation unit by
appending `#include <Library.cpp>` to the wrapped sketch. The catalogue that
decides which library belongs to which header and which source files are
appended lives in [`src/compiler/vendor-libraries.json`](../src/compiler/vendor-libraries.json)
and is shared by the app, the unit tests and
`scripts/verify-compiler-libraries.mjs`, so the verification cannot drift
away from what the browser actually compiles.

## Catalog

| Library | Version | Upstream | License |
| --- | --- | --- | --- |
| `Adafruit_NeoPixel` | 1.15.6 | https://github.com/adafruit/Adafruit_NeoPixel | LGPL-3.0-or-later (`COPYING`) |
| `EEPROM` | n/a | Original IOTSim implementation | MIT (same as this project) |
| `IRremote` | 3.3.0 | https://github.com/Arduino-IRremote/Arduino-IRremote | MIT (`LICENSE.txt`) |
| `Keypad` | 3.1.1 | https://github.com/Chris--A/Keypad | GPL-3.0 (`LICENSE`); the upstream `Keypad.h` header instead claims LGPL-2.1 |
| `LiquidCrystal` | 1.0.7 | https://github.com/arduino-libraries/LiquidCrystal | LGPL-2.1-or-later (`LICENSE.txt`) |
| `LiquidCrystal_I2C` | 1.1.4 | https://github.com/marcoschwartz/LiquidCrystal_I2C | Unspecified upstream - see `LiquidCrystal_I2C/NOTICE.txt` |
| `SoftwareSerial` | 1.0 | https://github.com/arduino/ArduinoCore-avr (`libraries/SoftwareSerial`) | LGPL-2.1-or-later - see `SoftwareSerial/LICENSE.txt` |
| `Stepper` | 1.1.3 | https://github.com/arduino-libraries/Stepper | LGPL-2.1-or-later (`LICENSE.txt`) |

## Notes per library

### `Adafruit_NeoPixel`

Taken from the `v1.15.6` tag. The RP2040 / TinyUSB specific sources are not
vendored because they are not used on AVR. `Adafruit_NeoPixel.h` only
includes `<Adafruit_TinyUSB.h>` when `USE_TINYUSB` is defined, so the AVR
build is self contained.

### `EEPROM`

This is **not** the Arduino AVR core's `EEPROM` library. It is a small,
original implementation written for IOTSim that exposes the same public API
(`EEPROM.read`, `EEPROM.write`, `EEPROM.update`, `EEPROM.length` and
`EEPROM[address]`) plus the `eeprom_read_byte` / `eeprom_write_byte` /
`eeprom_update_byte` helpers. The avr-libc runtime bundled with the
compiler does not ship those helpers, so IOTSim provides its own. The
implementation drives the ATmega328P EEPROM controller directly.

### `IRremote`

Taken from the `v3.3.0` tag with one deliberate change: the line

```c
#define SUPPRESS_ERROR_MESSAGE_FOR_BEGIN
```

in `IRremote.h` is enabled. Upstream ships it commented out and explains
why in the comment right above it — "activate it for all cores that does
not use the `-flto` flag, if you get false error messages regarding
`begin()` during compilation". The IOTSim compiler does not use `-flto`, so
without the patch GCC rejects the whole translation unit with

```
error: call to 'UsageError' declared with attribute error: Version > 3.0.1
```

even when the deprecated `IRsend::begin(bool, uint8_t)` overload is never
called. Because the attribute error aborts code generation, the assembler
input is truncated and the link fails with confusing "undefined reference to
`irparams`" errors. With the patch enabled the library compiles and links
(11,828 bytes of flash for a minimal `IrReceiver.begin()` sketch).

This library is split into many translation units upstream; because the
IOTSim compiler builds a single translation unit, every protocol
implementation (`ir_*.cpp`) that the default decode set depends on is
appended to the sketch as well. It is a best effort integration: the
library reserves a large amount of flash and RAM, so sketches that use it
may not fit into the simulated Uno.

### `Keypad`

The upstream repository ships a `LICENSE` file containing the GNU General
Public License version 3, while the header comment of `Keypad.h` states that
the library is licensed under LGPL-2.1. Both are recorded here; the
`LICENSE` file is reproduced verbatim next to the sources.

### `LiquidCrystal_I2C`

The upstream repository has no license file and no license statement at all.
The files are redistributed unmodified; see `LiquidCrystal_I2C/NOTICE.txt`.

### `SoftwareSerial`

Vendored from the `ArduinoCore-avr` repository, which does not ship a
standalone license file for this library. The LGPL-2.1-or-later notice from
the upstream header comment is reproduced in `SoftwareSerial/LICENSE.txt`.

### `Stepper`

Taken from the `v1.1.3` tag, unchanged.

## Updating a vendored library

1. Download the new upstream release.
2. Replace the `.h` / `.cpp` files in the matching folder (keep the folder
   layout flat, because the compiler resolves `#include <Library.h>` through
   the single `/arduino/core` include directory).
3. Refresh the upstream `LICENSE` file and update the table above.
4. If the library gained or lost source files, update
   `src/compiler/vendor-libraries.json` — the verification script fails
   when the catalogue and the vendored tree disagree.
5. Run `npm run verify:libraries` to make sure the library still compiles.
   The script compiles one tiny sketch per library and reports the flash
   usage against the Uno's 32,256-byte application area.
