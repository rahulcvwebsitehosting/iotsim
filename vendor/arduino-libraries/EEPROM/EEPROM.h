/*
 * EEPROM.h - minimal EEPROM support for the IOTSim AVR compiler.
 *
 * IMPORTANT: This is an ORIGINAL implementation written for IOTSim.  It is
 * not a copy of the Arduino AVR core's `EEPROM` library and it is not a copy
 * of avr-libc's `<avr/eeprom.h>` routines.  Only the public API names match
 * the Arduino convention so that existing sketches compile unchanged.
 *
 * The byte level helpers (`eeprom_read_byte`, `eeprom_write_byte` and
 * `eeprom_update_byte`) use the same signatures as avr-libc so that a sketch
 * may freely mix this header with `<avr/eeprom.h>`.
 */

#ifndef IOTSIM_EEPROM_H
#define IOTSIM_EEPROM_H

#include <Arduino.h>
#include <avr/eeprom.h>
#include <stdint.h>

#ifndef E2END
#error "The selected AVR device does not provide an EEPROM."
#endif

/**
 * Minimal EEPROM facade exposed through the global `EEPROM` object.
 *
 * The object mirrors the subset of the Arduino EEPROM API that makes sense
 * for a simulator: byte reads, byte writes, byte updates and the addressable
 * `operator[]` accessor.
 */
class EEPROMClass {
public:
  /** Reads one byte from EEPROM. */
  uint8_t read(int address) const;

  /** Writes one byte to EEPROM unconditionally. */
  void write(int address, uint8_t value);

  /** Writes one byte to EEPROM only when the stored value differs. */
  void update(int address, uint8_t value);

  /** Reads one byte from EEPROM. */
  uint8_t operator[](int address) const;

  /**
   * Reads one byte from EEPROM and returns a writable reference to it.
   * The reference points at a one byte cache, so the value is only pushed
   * back into the EEPROM when `update()` (or `write()`) is called.
   */
  uint8_t &operator[](int address);

  /** Number of addressable EEPROM bytes on this device. */
  static constexpr int length = E2END + 1;
};

extern EEPROMClass EEPROM;

#endif // IOTSIM_EEPROM_H
