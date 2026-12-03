/*
 * EEPROM.cpp - minimal EEPROM support for the IOTSim AVR compiler.
 *
 * IMPORTANT: This is an ORIGINAL implementation written for IOTSim.  It is
 * not a copy of the Arduino AVR core's `EEPROM` library and it is not a copy
 * of avr-libc's `<avr/eeprom.h>` routines.  Only the public API names match
 * the Arduino convention so that existing sketches compile unchanged.
 *
 * The implementation talks to the ATmega328P EEPROM controller directly:
 *   - `EEAR` selects the cell,
 *   - `EEDR` carries the data,
 *   - `EECR` starts the write and reports the busy state.
 */

#include "EEPROM.h"

#include <avr/io.h>

namespace {

// Single byte cache backing the writable `EEPROM[address]` accessor.
uint8_t gCachedByte = 0;
int gCachedAddress = -1;

} // namespace

extern "C" uint8_t eeprom_read_byte(const uint8_t *address) {
  // A pending write blocks the data register until it finishes.
  while (EECR & _BV(EEPE)) {
  }
  EEAR = reinterpret_cast<uint16_t>(address);
  return EEDR;
}

extern "C" void eeprom_write_byte(uint8_t *address, uint8_t value) {
  while (EECR & _BV(EEPE)) {
  }
  EEAR = reinterpret_cast<uint16_t>(address);
  EEDR = value;
  // EEMPE arms the controller, EEPE starts the write.
  EECR |= _BV(EEMPE);
  EECR |= _BV(EEPE);
}

extern "C" void eeprom_update_byte(uint8_t *address, uint8_t value) {
  if (eeprom_read_byte(address) != value) {
    eeprom_write_byte(address, value);
  }
}

constexpr int EEPROMClass::length;

uint8_t EEPROMClass::read(int address) const {
  return eeprom_read_byte(reinterpret_cast<const uint8_t *>(address));
}

void EEPROMClass::write(int address, uint8_t value) {
  eeprom_write_byte(reinterpret_cast<uint8_t *>(address), value);
}

void EEPROMClass::update(int address, uint8_t value) {
  eeprom_update_byte(reinterpret_cast<uint8_t *>(address), value);
}

uint8_t EEPROMClass::operator[](int address) const {
  return read(address);
}

uint8_t &EEPROMClass::operator[](int address) {
  if (gCachedAddress != address) {
    gCachedByte = read(address);
    gCachedAddress = address;
  }
  return gCachedByte;
}

EEPROMClass EEPROM;
