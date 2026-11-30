export type AvrPortName = 'B' | 'C' | 'D';

export interface GpioMapping {
  port: AvrPortName;
  bit: number;
  label: string;
}

/**
 * Arduino Uno digital/analog pin mapping for the ATmega328P.
 * Analog pins can also be used as digital pins 14-19.
 */
export const UNO_GPIO: Record<string, GpioMapping> = {
  '0': { port: 'D', bit: 0, label: 'D0 / RX' },
  '1': { port: 'D', bit: 1, label: 'D1 / TX' },
  '2': { port: 'D', bit: 2, label: 'D2' },
  '3': { port: 'D', bit: 3, label: 'D3 / PWM' },
  '4': { port: 'D', bit: 4, label: 'D4' },
  '5': { port: 'D', bit: 5, label: 'D5 / PWM' },
  '6': { port: 'D', bit: 6, label: 'D6 / PWM' },
  '7': { port: 'D', bit: 7, label: 'D7' },
  '8': { port: 'B', bit: 0, label: 'D8' },
  '9': { port: 'B', bit: 1, label: 'D9 / PWM' },
  '10': { port: 'B', bit: 2, label: 'D10 / PWM / SS' },
  '11': { port: 'B', bit: 3, label: 'D11 / PWM / MOSI' },
  '12': { port: 'B', bit: 4, label: 'D12 / MISO' },
  '13': { port: 'B', bit: 5, label: 'D13 / SCK' },
  A0: { port: 'C', bit: 0, label: 'A0' },
  A1: { port: 'C', bit: 1, label: 'A1' },
  A2: { port: 'C', bit: 2, label: 'A2' },
  A3: { port: 'C', bit: 3, label: 'A3' },
  A4: { port: 'C', bit: 4, label: 'A4 / SDA' },
  A5: { port: 'C', bit: 5, label: 'A5 / SCL' },
};

export const UNO_GROUND_PINS = new Set(['GND.1', 'GND.2', 'GND.3']);
export const UNO_POWER_PINS = new Set(['5V', '3.3V']);

export function isGroundPin(pin: string): boolean {
  return UNO_GROUND_PINS.has(pin);
}

export function isPowerPin(pin: string): boolean {
  return UNO_POWER_PINS.has(pin);
}
