import type { PropertyValue } from './types';

export type PartCategory =
  | 'boards'
  | 'basics'
  | 'inputs'
  | 'outputs'
  | 'displays'
  | 'sensors'
  | 'motion'
  | 'connectivity'
  | 'power';

export type Fidelity = 'simulated' | 'model' | 'visual';

export interface PropertyOption {
  value: string;
  label: string;
}

export interface PropertyDef {
  key: string;
  label: string;
  control: 'select' | 'range' | 'toggle' | 'text';
  options?: readonly PropertyOption[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  hint?: string;
}

export interface PinLayout {
  name: string;
  x: number;
  y: number;
}

export type SimModel =
  | { kind: 'led' }
  | { kind: 'rgb-led' }
  | { kind: 'resistor' }
  | { kind: 'button' }
  | { kind: 'switch' }
  | { kind: 'dip8' }
  | { kind: 'pot'; max: number }
  | { kind: 'bar'; channels: number }
  | { kind: 'sevenseg' }
  | { kind: 'buzzer' }
  | { kind: 'servo' }
  | { kind: 'relay' }
  | { kind: 'lcd'; cols: number; rows: number }
  | { kind: 'analog-sensor'; outPin: string; digitalPin?: string; invertDigital?: boolean }
  | { kind: 'digital-sensor'; outPin: string; activeHigh: boolean }
  | { kind: 'heartbeat'; outPin: string }
  | { kind: 'joystick' }
  | { kind: 'keypad' }
  | { kind: 'hc-sr04' }
  | { kind: 'dht22' }
  | { kind: 'neopixel'; pixels: number }
  | { kind: 'ssd1306' }
  | { kind: 'motor' }
  | { kind: 'traffic' }
  | { kind: 'passive' };

export interface PartDefinition {
  type: string;
  label: string;
  shortLabel: string;
  description: string;
  category: PartCategory;
  tag: string | null;
  pins: readonly string[];
  pinLayout?: readonly PinLayout[];
  defaults: Record<string, PropertyValue>;
  properties: readonly PropertyDef[];
  sim: SimModel;
  keywords: readonly string[];
  fidelity: Fidelity;
  width?: number;
  height?: number;
  accent?: string;
  code?: string;
  note?: string;
}

export interface CategoryDefinition {
  id: PartCategory;
  label: string;
  blurb: string;
}

export const PART_CATEGORIES: readonly CategoryDefinition[] = [
  { id: 'boards', label: 'Boards', blurb: 'The brain of the bench' },
  { id: 'basics', label: 'Basics', blurb: 'Parts you reach for first' },
  { id: 'inputs', label: 'Inputs', blurb: 'Switches, knobs, keypads' },
  { id: 'outputs', label: 'Outputs', blurb: 'Light, sound, movement' },
  { id: 'displays', label: 'Displays', blurb: 'Text, pixels, panels' },
  { id: 'sensors', label: 'Sensors', blurb: 'Things that notice the world' },
  { id: 'motion', label: 'Motion', blurb: 'Motors and actuators' },
  { id: 'connectivity', label: 'Connectivity', blurb: 'Radios, buses, storage' },
  { id: 'power', label: 'Power', blurb: 'Delivery and switching' },
];

export const MODULE_WIDTH = 138;
export const MODULE_HEIGHT = 104;
const MODULE_PIN_Y = 92;

const LED_COLOR_VALUES = ['red', 'green', 'blue', 'yellow', 'orange', 'white', 'warm-white', 'uv'] as const;
const RESISTOR_VALUE_VALUES = ['220', '330', '470', '1000', '2200', '4700', '10000', '100000'] as const;

const colorOptions = LED_COLOR_VALUES.map((value) => ({ value, label: value.replace('-', ' ') }));
const resistorOptions = RESISTOR_VALUE_VALUES.map((value) => ({ value, label: `${value} Ω` }));

const commonKeywords = ['arduino', 'uno', 'electronics', 'iot'];

function base(
  type: string,
  label: string,
  shortLabel: string,
  description: string,
  category: PartCategory,
  tag: string | null,
  pins: readonly string[],
  sim: SimModel,
  options: {
    defaults?: Record<string, PropertyValue>;
    properties?: readonly PropertyDef[];
    keywords?: readonly string[];
    fidelity?: Fidelity;
    width?: number;
    height?: number;
    accent?: string;
    code?: string;
    note?: string;
  } = {},
): PartDefinition {
  return {
    type,
    label,
    shortLabel,
    description,
    category,
    tag,
    pins,
    defaults: options.defaults ?? {},
    properties: options.properties ?? [],
    sim,
    keywords: [...commonKeywords, ...(options.keywords ?? [])],
    fidelity: options.fidelity ?? 'simulated',
    width: options.width,
    height: options.height,
    accent: options.accent,
    code: options.code,
    note: options.note,
  };
}

function modulePart(
  type: string,
  label: string,
  code: string,
  description: string,
  category: PartCategory,
  pins: readonly string[],
  sim: SimModel,
  options: {
    defaults?: Record<string, PropertyValue>;
    properties?: readonly PropertyDef[];
    keywords?: readonly string[];
    fidelity?: Fidelity;
    accent?: string;
    note?: string;
  } = {},
): PartDefinition {
  const width = Math.max(MODULE_WIDTH, pins.length * 26 + 24);
  const pinLayout: PinLayout[] = pins.map((name, index) => ({
    name,
    x: (index + 0.5) * (width / pins.length),
    y: MODULE_PIN_Y,
  }));
  return {
    ...base(type, label, code, description, category, null, pins, sim, {
      ...options,
      accent: options.accent ?? '#8a5a2b',
      code,
      width,
      height: MODULE_HEIGHT,
    }),
    pinLayout,
  };
}

const levelProperty: PropertyDef = {
  key: 'level',
  label: 'Physical world',
  control: 'range',
  min: 0,
  max: 100,
  step: 1,
  unit: '%',
};
const thresholdProperty: PropertyDef = {
  key: 'threshold',
  label: 'Digital trip',
  control: 'range',
  min: 0,
  max: 100,
  step: 1,
  unit: '%',
  hint: 'DO goes high above this level',
};
const activeProperty: PropertyDef = {
  key: 'active',
  label: 'Triggered',
  control: 'toggle',
  hint: 'Flip the sensing element',
};

const ANALOG_SENSOR_DEFAULTS = { level: 55, threshold: 50 };
const DIGITAL_SENSOR_DEFAULTS = { active: false };

const analogSensors: readonly PartDefinition[] = [
  modulePart('soil-moisture', 'Soil moisture', 'SOIL', 'Resistive probe. Dry soil reads low, wet soil reads high.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { level: 35, threshold: 45 }, properties: [levelProperty, thresholdProperty], keywords: ['water', 'plant', 'probe'], accent: '#5a6b3f' }),
  modulePart('rain-sensor', 'Rain sensor', 'RAIN', 'Conductive rain board. The wetter it gets, the higher the analogue reading.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { level: 20, threshold: 50 }, properties: [levelProperty, thresholdProperty], keywords: ['water', 'weather', 'drop'], accent: '#375f6b' }),
  modulePart('water-level', 'Water level', 'H2O', 'Floating probe for tank level. Set the water height in the inspector.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, { defaults: { level: 40 }, properties: [levelProperty], keywords: ['tank', 'liquid', 'float'], accent: '#375f6b' }),
  modulePart('vibration-sensor', 'Vibration switch', 'VIB', 'Spring contact that closes when knocked. Toggle it as a digital input.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'digital-sensor', outPin: 'OUT', activeHigh: true }, { defaults: { ...DIGITAL_SENSOR_DEFAULTS }, properties: [activeProperty], keywords: ['shake', 'knock', 'sw420'], accent: '#8a5a2b' }),
  modulePart('hall-effect', 'Hall effect', 'HALL', 'Magnetic field switch. Flip the magnet in the inspector.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'digital-sensor', outPin: 'OUT', activeHigh: true }, { defaults: { ...DIGITAL_SENSOR_DEFAULTS }, properties: [activeProperty], keywords: ['magnet', 'a3144'], accent: '#4b5a63' }),
  modulePart('reed-switch', 'Reed switch', 'REED', 'Glass magnetic contact. The classic door and window sensor.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'digital-sensor', outPin: 'OUT', activeHigh: true }, { defaults: { ...DIGITAL_SENSOR_DEFAULTS }, properties: [activeProperty], keywords: ['magnet', 'door', 'window'], accent: '#4b5a63' }),
  modulePart('touch-sensor', 'Touch sensor', 'TTP', 'Capacitive pad. Toggle a touch in the inspector.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'digital-sensor', outPin: 'OUT', activeHigh: true }, { defaults: { ...DIGITAL_SENSOR_DEFAULTS }, properties: [activeProperty], keywords: ['capacitive', 'ttp223'], accent: '#2f6f6b' }),
  modulePart('knock-sensor', 'Knock sensor', 'KNK', 'Piezo disc that detects a tap. Good for percussion and wake-ups.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'digital-sensor', outPin: 'OUT', activeHigh: true }, { defaults: { ...DIGITAL_SENSOR_DEFAULTS }, properties: [activeProperty], keywords: ['piezo', 'tap', 'sound'], accent: '#a34a3a' }),
  modulePart('lm35', 'LM35 temperature', 'LM35', 'Linear analogue temperature sensor. 10 mV per °C.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, { defaults: { level: 40 }, properties: [levelProperty], keywords: ['temperature', 'analogue', 'celsius'], accent: '#a34a3a', note: 'OUT is modelled as 0–5 V across the slider range.' }),
  modulePart('mq2-gas', 'Gas / smoke', 'MQ2', 'Combustible gas and smoke sensor. Analogue and digital outputs.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { ...ANALOG_SENSOR_DEFAULTS }, properties: [levelProperty, thresholdProperty], keywords: ['smoke', 'lpg', 'gas'], accent: '#4b5a63' }),
  modulePart('mq3-alcohol', 'Alcohol sensor', 'MQ3', 'Alcohol vapour sensor. Useful for breath-analyser demos.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { ...ANALOG_SENSOR_DEFAULTS }, properties: [levelProperty, thresholdProperty], keywords: ['ethanol', 'gas'], accent: '#4b5a63' }),
  modulePart('mq4-methane', 'Methane sensor', 'MQ4', 'Natural gas / methane sensor with analogue output.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { ...ANALOG_SENSOR_DEFAULTS }, properties: [levelProperty, thresholdProperty], keywords: ['ch4', 'gas'], accent: '#4b5a63' }),
  modulePart('mq5-lpg', 'LPG sensor', 'MQ5', 'Liquefied petroleum gas sensor.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { ...ANALOG_SENSOR_DEFAULTS }, properties: [levelProperty, thresholdProperty], keywords: ['gas', 'lpg'], accent: '#4b5a63' }),
  modulePart('mq6-butane', 'Butane sensor', 'MQ6', 'Butane and propane sensor.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { ...ANALOG_SENSOR_DEFAULTS }, properties: [levelProperty, thresholdProperty], keywords: ['gas', 'butane'], accent: '#4b5a63' }),
  modulePart('mq7-co', 'Carbon monoxide', 'MQ7', 'Carbon monoxide sensor. Warm-up time is not modelled.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { ...ANALOG_SENSOR_DEFAULTS }, properties: [levelProperty, thresholdProperty], keywords: ['co', 'gas', 'safety'], accent: '#4b5a63' }),
  modulePart('mq8-hydrogen', 'Hydrogen sensor', 'MQ8', 'Hydrogen gas sensor.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { ...ANALOG_SENSOR_DEFAULTS }, properties: [levelProperty, thresholdProperty], keywords: ['h2', 'gas'], accent: '#4b5a63' }),
  modulePart('mq9-gas', 'CO / flammable gas', 'MQ9', 'Carbon monoxide and combustible gas sensor.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { ...ANALOG_SENSOR_DEFAULTS }, properties: [levelProperty, thresholdProperty], keywords: ['co', 'gas'], accent: '#4b5a63' }),
  modulePart('mq135-air', 'Air quality', 'MQ135', 'Air-quality sensor for smoke, ammonia and other pollutants.', 'sensors', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, { defaults: { ...ANALOG_SENSOR_DEFAULTS }, properties: [levelProperty, thresholdProperty], keywords: ['air', 'pollution', 'gas'], accent: '#5a6b3f' }),
  modulePart('dust-gp2y', 'Dust sensor', 'DUST', 'Optical dust sensor with an analogue output.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, { defaults: { level: 30 }, properties: [levelProperty], keywords: ['pm2.5', 'air', 'particulate'], accent: '#4b5a63' }),
  modulePart('ir-obstacle', 'IR obstacle', 'IR', 'Reflective infrared proximity switch.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'digital-sensor', outPin: 'OUT', activeHigh: false }, { defaults: { ...DIGITAL_SENSOR_DEFAULTS }, properties: [activeProperty], keywords: ['proximity', 'obstacle', 'infrared'], accent: '#2f6f6b' }),
  modulePart('fsr-force', 'Force sensor', 'FSR', 'Force-sensitive resistor. Press harder in the inspector.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, { defaults: { level: 30 }, properties: [levelProperty], keywords: ['pressure', 'force', 'fsr402'], accent: '#7a4e3b' }),
  modulePart('flex-sensor', 'Flex sensor', 'FLEX', 'Bend-sensitive resistor for gloves and hinges.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, { defaults: { level: 25 }, properties: [levelProperty], keywords: ['bend', 'glove'], accent: '#7a4e3b' }),
  modulePart('acs712-current', 'Current sensor', 'ACS', 'Hall-effect current sensor, ±5 A model.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, { defaults: { level: 50 }, properties: [levelProperty], keywords: ['amps', 'current', 'acs712'], accent: '#8a5a2b' }),
  modulePart('voltage-sensor', 'Voltage sensor', 'VOLT', 'Resistive divider for measuring up to 25 V.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, { defaults: { level: 40 }, properties: [levelProperty], keywords: ['divider', 'battery', 'voltage'], accent: '#8a5a2b' }),
  modulePart('ph-sensor', 'pH probe', 'pH', 'Analogue pH interface board. Calibration is not modelled.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, { defaults: { level: 50 }, properties: [levelProperty], keywords: ['water', 'chemistry'], accent: '#2f6f6b' }),
  modulePart('ec-sensor', 'EC sensor', 'EC', 'Electrical conductivity probe for hydroponics.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, { defaults: { level: 45 }, properties: [levelProperty], keywords: ['water', 'nutrient'], accent: '#2f6f6b' }),
  modulePart('uv-sensor', 'UV sensor', 'UV', 'Ultraviolet light sensor with an analogue output.', 'sensors', ['VCC', 'GND', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, { defaults: { level: 20 }, properties: [levelProperty], keywords: ['sun', 'light', 'guva'], accent: '#c98a2b' }),
];

const digitalSensorList: readonly PartDefinition[] = [
  modulePart('line-tracking', 'Line tracker', 'LINE', 'Two reflective sensors for following a line. L and R are modelled together.', 'sensors', ['VCC', 'GND', 'L', 'R'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['line', 'robot', 'tcrt5000'], accent: '#4b5a63', note: 'Two-channel module; use the IR obstacle part for a simulated single channel.' }),
];

const connectivity: readonly PartDefinition[] = [
  modulePart('dht11', 'DHT11', 'DHT11', 'Basic temperature and humidity sensor. Uses the DHT one-wire family timing.', 'sensors', ['VCC', 'GND', 'DATA'], { kind: 'passive' }, { fidelity: 'visual', defaults: { temperature: 24, humidity: 55 }, properties: [{ key: 'temperature', label: 'Temperature', control: 'range', min: 0, max: 50, step: 1, unit: '°C' }, { key: 'humidity', label: 'Humidity', control: 'range', min: 20, max: 90, step: 1, unit: '%' }], keywords: ['temperature', 'humidity'], accent: '#2f6f6b', note: 'Use the DHT22 part for protocol simulation.' }),
  modulePart('bmp280', 'BMP280', 'BMP', 'Pressure and temperature sensor on I²C.', 'sensors', ['VCC', 'GND', 'SDA', 'SCL'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['pressure', 'altitude', 'i2c'], accent: '#375f6b', note: 'I²C protocol model not implemented yet.' }),
  modulePart('bh1750', 'BH1750 light', 'BH', 'Digital ambient light sensor on I²C.', 'sensors', ['VCC', 'GND', 'SDA', 'SCL'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['lux', 'light', 'i2c'], accent: '#c98a2b', note: 'I²C protocol model not implemented yet.' }),
  modulePart('ds18b20', 'DS18B20', 'DS18', 'Waterproof 1-Wire temperature probe.', 'sensors', ['VCC', 'GND', 'DATA'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['temperature', '1wire', 'probe'], accent: '#375f6b', note: '1-Wire protocol model not implemented yet.' }),
  modulePart('max30102', 'Pulse oximeter', 'MAX', 'Heart-rate and SpO₂ sensor on I²C.', 'sensors', ['VCC', 'GND', 'SDA', 'SCL'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['heart', 'oxygen', 'i2c'], accent: '#a34a3a', note: 'I²C protocol model not implemented yet.' }),
  modulePart('adxl345', 'ADXL345', 'ADXL', 'Three-axis accelerometer on I²C or SPI.', 'sensors', ['VCC', 'GND', 'SDA', 'SCL'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['acceleration', 'tilt', 'i2c'], accent: '#4b5a63', note: 'Use the tilt switch for a simulated movement input.' }),
  modulePart('hmc5883l', 'Compass', 'HMC', 'Three-axis magnetometer on I²C.', 'sensors', ['VCC', 'GND', 'SDA', 'SCL'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['compass', 'magnetometer', 'i2c'], accent: '#4b5a63', note: 'I²C protocol model not implemented yet.' }),
  modulePart('vl53l0x', 'Time of flight', 'TOF', 'Laser distance sensor on I²C.', 'sensors', ['VCC', 'GND', 'SDA', 'SCL'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['distance', 'laser', 'i2c'], accent: '#375f6b', note: 'Use HC-SR04 for simulated distance.' }),
  modulePart('tcs3200', 'Colour sensor', 'RGB', 'Frequency-output colour sensor.', 'sensors', ['VCC', 'GND', 'OUT', 'S2', 'S3'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['colour', 'color', 'tcs3200'], accent: '#a34a3a', note: 'Frequency output not modelled yet.' }),
  modulePart('rfid-rc522', 'RFID RC522', 'RFID', '13.56 MHz card reader on SPI.', 'connectivity', ['VCC', 'GND', 'SCK', 'MISO', 'MOSI', 'CS'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['rfid', 'nfc', 'spi'], accent: '#4b5a63', note: 'SPI protocol model not implemented yet.' }),
  modulePart('nrf24l01', 'nRF24L01', 'NRF', '2.4 GHz radio transceiver on SPI.', 'connectivity', ['VCC', 'GND', 'SCK', 'MISO', 'MOSI', 'CS'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['radio', 'wireless', 'spi'], accent: '#375f6b', note: 'SPI protocol model not implemented yet.' }),
  modulePart('lora-sx1278', 'LoRa SX1278', 'LORA', 'Long-range radio module on SPI.', 'connectivity', ['VCC', 'GND', 'SCK', 'MISO', 'MOSI', 'CS'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['lora', 'radio', 'spi'], accent: '#5a6b3f', note: 'SPI protocol model not implemented yet.' }),
  modulePart('sd-module', 'SD card', 'SD', 'SPI storage breakout.', 'connectivity', ['VCC', 'GND', 'SCK', 'MISO', 'MOSI', 'CS'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['storage', 'fat', 'spi'], accent: '#4b5a63', note: 'Use the microSD part for the same visual model.' }),
  modulePart('gps-neo6m', 'GPS NEO-6M', 'GPS', 'Serial GPS receiver with a position model in the inspector.', 'connectivity', ['VCC', 'GND', 'TX', 'RX'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['gps', 'nmea', 'uart'], accent: '#5a6b3f', note: 'NMEA serial output not modelled yet.' }),
  modulePart('hc05-bluetooth', 'HC-05 Bluetooth', 'HC05', 'Serial Bluetooth bridge.', 'connectivity', ['VCC', 'GND', 'TX', 'RX'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['bluetooth', 'serial', 'uart'], accent: '#375f6b', note: 'Serial bridge not modelled yet.' }),
  modulePart('esp01-wifi', 'ESP-01 Wi-Fi', 'ESP', 'Serial Wi-Fi module.', 'connectivity', ['VCC', 'GND', 'TX', 'RX'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['wifi', 'esp8266', 'uart'], accent: '#4b5a63', note: 'Network emulation is out of scope for the browser-only build.' }),
  modulePart('sim800l-gsm', 'SIM800L GSM', 'GSM', 'Serial GSM module for SMS demos.', 'connectivity', ['VCC', 'GND', 'TX', 'RX'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['gsm', 'sms', 'uart'], accent: '#8a5a2b', note: 'Cellular emulation is out of scope.' }),
  modulePart('fingerprint', 'Fingerprint', 'FP', 'Serial fingerprint scanner.', 'connectivity', ['VCC', 'GND', 'TX', 'RX'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['biometric', 'serial'], accent: '#4b5a63', note: 'Serial protocol model not implemented yet.' }),
  modulePart('ds3231', 'DS3231 RTC', 'RTC', 'Precise real-time clock on I²C.', 'connectivity', ['VCC', 'GND', 'SDA', 'SCL'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['clock', 'time', 'i2c'], accent: '#375f6b', note: 'I²C protocol model not implemented yet.' }),
  modulePart('at24c32', 'AT24C32 EEPROM', '24C', 'I²C EEPROM for settings and logs.', 'connectivity', ['VCC', 'GND', 'SDA', 'SCL'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['memory', 'storage', 'i2c'], accent: '#4b5a63', note: 'I²C protocol model not implemented yet.' }),
  modulePart('ads1115', 'ADS1115 ADC', 'ADS', '16-bit four-channel ADC on I²C.', 'connectivity', ['VCC', 'GND', 'SDA', 'SCL'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['adc', 'i2c'], accent: '#375f6b', note: 'I²C protocol model not implemented yet.' }),
  modulePart('pcf8574', 'PCF8574 expander', 'PCF', 'Eight extra I/O pins on I²C.', 'connectivity', ['VCC', 'GND', 'SDA', 'SCL'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['expander', 'i2c'], accent: '#4b5a63', note: 'I²C protocol model not implemented yet.' }),
  modulePart('tm1637', 'TM1637 display', 'TM', 'Four-digit seven-segment display on a two-wire bus.', 'displays', ['VCC', 'GND', 'CLK', 'DIO'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['display', 'seven segment'], accent: '#a34a3a', note: 'TM1637 protocol model not implemented yet.' }),
  modulePart('max7219', 'MAX7219 matrix', '7219', '8×8 LED matrix driver on SPI.', 'displays', ['VCC', 'GND', 'DIN', 'CS', 'CLK'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['matrix', 'display', 'spi'], accent: '#a34a3a', note: 'SPI protocol model not implemented yet.' }),
];

const outputModules: readonly PartDefinition[] = [
  modulePart('traffic-light', 'Traffic light', 'TL', 'Red, amber and green lamps on one module.', 'outputs', ['GND', 'R', 'Y', 'G'], { kind: 'traffic' }, { keywords: ['led', 'road', 'signal'], accent: '#4b5a63' }),
  modulePart('dc-motor', 'DC motor', 'M', 'Small geared motor driven by a transistor or driver.', 'motion', ['1', '2'], { kind: 'motor' }, { keywords: ['motor', 'spin'], accent: '#8a5a2b' }),
  modulePart('pump', 'Water pump', 'PUMP', 'Submersible pump, modelled as a motor load.', 'motion', ['1', '2'], { kind: 'motor' }, { keywords: ['water', 'motor'], accent: '#375f6b' }),
  modulePart('fan', 'Fan', 'FAN', 'Cooling fan, modelled as a motor load.', 'motion', ['1', '2'], { kind: 'motor' }, { keywords: ['cooling', 'motor'], accent: '#4b5a63' }),
  modulePart('solenoid-lock', 'Solenoid lock', 'LOCK', 'Electric door lock. Energise to open.', 'motion', ['1', '2'], { kind: 'motor' }, { keywords: ['door', 'lock', 'solenoid'], accent: '#8a5a2b' }),
  modulePart('speaker', 'Speaker', 'SPK', 'Small speaker; displays signal activity like a buzzer.', 'outputs', ['1', '2'], { kind: 'buzzer' }, { keywords: ['sound', 'audio', 'speaker'], accent: '#4b5a63' }),
  modulePart('relay-module', 'Relay module', 'RLY', 'Single-channel relay board with an active-low input.', 'power', ['VCC', 'GND', 'IN'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['relay', 'switch', 'mains'], accent: '#2f6f6b', note: 'Use the bare KS2E-M-DC5 relay for contact switching.' }),
  modulePart('mosfet-module', 'MOSFET switch', 'FET', 'Logic-level MOSFET for driving a DC load.', 'power', ['VCC', 'GND', 'IN', 'OUT+', 'OUT-'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['mosfet', 'driver'], accent: '#2f6f6b', note: 'Power switching is visual only.' }),
  modulePart('l298n', 'L298N driver', 'L298', 'Dual H-bridge motor driver.', 'motion', ['VCC', 'GND', 'IN1', 'IN2', 'IN3', 'IN4'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['motor', 'driver', 'h-bridge'], accent: '#8a5a2b', note: 'Motor driver logic is visual only.' }),
  modulePart('a4988', 'A4988 driver', 'A498', 'Stepper driver with STEP and DIR inputs.', 'motion', ['VCC', 'GND', 'STEP', 'DIR'], { kind: 'passive' }, { fidelity: 'visual', keywords: ['stepper', 'driver'], accent: '#8a5a2b', note: 'Stepper driver logic is visual only.' }),
];

export const PART_DEFS: Record<string, PartDefinition> = Object.fromEntries(
  (
    [
      base('arduino-uno', 'Arduino Uno', 'Uno', 'ATmega328P board. Runs real compiled AVR firmware.', 'boards', 'wokwi-arduino-uno', [
        '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13',
        'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A4.2', 'A5.2',
        'GND.1', 'GND.2', 'GND.3', '5V', '3.3V', 'VIN', 'AREF', 'RESET', 'IOREF',
      ], { kind: 'passive' }, {
        keywords: ['atmega328p', 'microcontroller'],
        fidelity: 'simulated',
        width: 274,
        height: 220,
        accent: '#2f6f6b',
        code: 'UNO',
      }),
      base('wokwi-led', 'LED', 'LED', 'Standard 5 mm LED. Anode and cathode pins.', 'basics', 'wokwi-led', ['A', 'C'], { kind: 'led' }, {
        defaults: { color: 'red' },
        properties: [{ key: 'color', label: 'Colour', control: 'select', options: colorOptions }],
        keywords: ['light', 'diode', 'indicator'],
        accent: '#a34a3a',
        code: 'LED',
      }),
      base('wokwi-rgb-led', 'RGB LED', 'RGB', 'Four-pin RGB LED with a common cathode.', 'basics', 'wokwi-rgb-led', ['R', 'COM', 'G', 'B'], { kind: 'rgb-led' }, {
        keywords: ['colour', 'light', 'diode'],
        accent: '#a34a3a',
        code: 'RGB',
      }),
      base('wokwi-resistor', 'Resistor', 'R', 'Current-limiting resistor. Value is shown by the colour bands.', 'basics', 'wokwi-resistor', ['1', '2'], { kind: 'resistor' }, {
        defaults: { value: '220' },
        properties: [{ key: 'value', label: 'Resistance', control: 'select', options: resistorOptions }],
        keywords: ['ohm', 'passive'],
        accent: '#c98a2b',
        code: 'R',
      }),
      base('wokwi-pushbutton', 'Pushbutton', 'BTN', 'Momentary tactile switch. Wire one side to a pin, the other to GND.', 'inputs', 'wokwi-pushbutton', ['1.l', '2.l', '1.r', '2.r'], { kind: 'button' }, {
        defaults: { label: '' },
        properties: [{ key: 'label', label: 'Label', control: 'text' }],
        keywords: ['button', 'switch', 'tactile'],
        accent: '#4b5a63',
        code: 'BTN',
      }),
      base('wokwi-pushbutton-6mm', 'Mini pushbutton', '6mm', 'Small 6 mm momentary switch for tight layouts.', 'inputs', 'wokwi-pushbutton-6mm', ['1.l', '2.l', '1.r', '2.r'], { kind: 'button' }, {
        keywords: ['button', 'switch', 'tactile'],
        accent: '#4b5a63',
        code: '6mm',
      }),
      base('wokwi-slide-switch', 'Slide switch', 'SW', 'Single-pole double-throw switch. Common pin 2.', 'inputs', 'wokwi-slide-switch', ['1', '2', '3'], { kind: 'switch' }, {
        defaults: { position: 0 },
        properties: [{ key: 'position', label: 'Position', control: 'toggle', hint: 'Left connects 1–2, right connects 2–3' }],
        keywords: ['switch', 'spdt'],
        accent: '#4b5a63',
        code: 'SW',
      }),
      base('wokwi-dip-switch-8', 'DIP switch ×8', 'DIP', 'Eight independent switches in one package.', 'inputs', 'wokwi-dip-switch-8', ['1a', '2a', '3a', '4a', '5a', '6a', '7a', '8a', '8b', '7b', '6b', '5b', '4b', '3b', '2b', '1b'], { kind: 'dip8' }, {
        defaults: { values: '00000000' },
        keywords: ['switch', 'dip', 'bank'],
        accent: '#a34a3a',
        code: 'DIP',
      }),
      base('wokwi-potentiometer', 'Potentiometer', 'POT', 'Three-terminal knob. Wiper voltage is read on an analogue pin.', 'inputs', 'wokwi-potentiometer', ['GND', 'SIG', 'VCC'], { kind: 'pot', max: 1023 }, {
        defaults: { value: 512 },
        properties: [{ key: 'value', label: 'Knob', control: 'range', min: 0, max: 1023, step: 1 }],
        keywords: ['knob', 'analogue', 'variable resistor'],
        accent: '#8a5a2b',
        code: 'POT',
      }),
      base('wokwi-slide-potentiometer', 'Slide pot', 'SLIDE', 'Linear fader for smooth analogue control.', 'inputs', 'wokwi-slide-potentiometer', ['VCC', 'SIG', 'GND'], { kind: 'pot', max: 100 }, {
        defaults: { value: 50 },
        properties: [{ key: 'value', label: 'Fader', control: 'range', min: 0, max: 100, step: 1 }],
        keywords: ['slider', 'fader', 'analogue'],
        accent: '#8a5a2b',
        code: 'SLIDE',
      }),
      base('wokwi-analog-joystick', 'Analog joystick', 'JOY', 'Two potentiometers and a push switch in one stick.', 'inputs', 'wokwi-analog-joystick', ['VCC', 'VERT', 'HORZ', 'SEL', 'GND'], { kind: 'joystick' }, {
        defaults: { x: 0, y: 0, pressed: false },
        keywords: ['thumbstick', 'analogue', 'controller'],
        accent: '#4b5a63',
        code: 'JOY',
      }),
      base('wokwi-membrane-keypad', 'Membrane keypad', 'KEY', '4×4 matrix keypad. Click keys on the canvas.', 'inputs', 'wokwi-membrane-keypad', ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'], { kind: 'keypad' }, {
        keywords: ['keypad', 'matrix', 'buttons'],
        accent: '#4b5a63',
        code: 'KEY',
      }),
      base('wokwi-ky-040', 'Rotary encoder', 'ENC', 'KY-040 encoder with a push switch. Visual model.', 'inputs', 'wokwi-ky-040', ['CLK', 'DT', 'SW', 'VCC', 'GND'], { kind: 'passive' }, {
        fidelity: 'visual',
        keywords: ['encoder', 'rotary', 'knob'],
        accent: '#4b5a63',
        code: 'ENC',
        note: 'Encoder pulses are not modelled yet.',
      }),
      base('wokwi-buzzer', 'Buzzer', 'BUZ', 'Piezo buzzer. A music note appears while the pin is toggling.', 'outputs', 'wokwi-buzzer', ['1', '2'], { kind: 'buzzer' }, {
        keywords: ['sound', 'piezo', 'tone'],
        accent: '#8a5a2b',
        code: 'BUZ',
      }),
      base('wokwi-servo', 'Servo', 'SERVO', 'Hobby servo. Pulse width on the PWM pin sets the angle.', 'motion', 'wokwi-servo', ['GND', 'V+', 'PWM'], { kind: 'servo' }, {
        defaults: { horn: 'single' },
        properties: [{ key: 'horn', label: 'Horn', control: 'select', options: [{ value: 'single', label: 'Single' }, { value: 'double', label: 'Double' }, { value: 'cross', label: 'Cross' }] }],
        keywords: ['motor', 'pwm', 'angle'],
        accent: '#a34a3a',
        code: 'SERVO',
      }),
      base('wokwi-ks2e-m-dc5', 'Relay', 'RLY', 'Bare relay. Coil pins and changeover contacts.', 'power', 'wokwi-ks2e-m-dc5', ['NO2', 'NC2', 'P2', 'COIL2', 'NO1', 'NC1', 'P1', 'COIL1'], { kind: 'relay' }, {
        keywords: ['relay', 'switch', 'mains'],
        accent: '#c98a2b',
        code: 'RLY',
      }),
      base('wokwi-led-bar-graph', 'LED bar graph', 'BAR', 'Ten LEDs in a row, each with its own anode and cathode.', 'displays', 'wokwi-led-bar-graph', ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10'], { kind: 'bar', channels: 10 }, {
        keywords: ['led', 'bar', 'meter'],
        accent: '#a34a3a',
        code: 'BAR',
      }),
      base('wokwi-7segment', '7-segment', '7SEG', 'Single-digit seven-segment display with decimal point.', 'displays', 'wokwi-7segment', ['COM.1', 'COM.2', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'], { kind: 'sevenseg' }, {
        defaults: { color: 'red' },
        properties: [{ key: 'color', label: 'Colour', control: 'select', options: [{ value: 'red', label: 'Red' }, { value: 'green', label: 'Green' }, { value: 'blue', label: 'Blue' }, { value: 'yellow', label: 'Yellow' }] }],
        keywords: ['display', 'digit', 'segment'],
        accent: '#a34a3a',
        code: '7SEG',
      }),
      base('wokwi-lcd1602', 'LCD 16×2', 'LCD', 'Character LCD with an HD44780 controller. 4-bit and 8-bit modes.', 'displays', 'wokwi-lcd1602', ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'], { kind: 'lcd', cols: 16, rows: 2 }, {
        defaults: { backlight: true },
        properties: [{ key: 'backlight', label: 'Backlight', control: 'toggle' }],
        keywords: ['lcd', 'text', 'hd44780', 'display'],
        accent: '#2f6f6b',
        code: 'LCD',
      }),
      base('wokwi-lcd2004', 'LCD 20×4', 'LCD', 'Larger HD44780 character LCD.', 'displays', 'wokwi-lcd2004', ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'], { kind: 'lcd', cols: 20, rows: 4 }, {
        defaults: { backlight: true },
        properties: [{ key: 'backlight', label: 'Backlight', control: 'toggle' }],
        keywords: ['lcd', 'text', 'hd44780', 'display'],
        accent: '#2f6f6b',
        code: 'LCD',
      }),
      base('wokwi-ssd1306', 'OLED 128×64', 'OLED', 'Monochrome OLED on I²C with an SSD1306 controller.', 'displays', 'wokwi-ssd1306', ['DATA', 'CLK', 'DC', 'RST', 'CS', '3V3', 'VIN', 'GND'], { kind: 'ssd1306' }, {
        fidelity: 'visual',
        keywords: ['oled', 'i2c', 'display', 'ssd1306'],
        accent: '#375f6b',
        code: 'OLED',
        note: 'I²C protocol model not implemented yet; the panel is a visual model.',
      }),
      base('wokwi-ili9341', 'TFT 2.4"', 'TFT', 'Colour TFT on SPI. Visual model only.', 'displays', 'wokwi-ili9341', ['VCC', 'GND', 'CS', 'RST', 'D/C', 'MOSI', 'SCK', 'LED', 'MISO'], { kind: 'passive' }, {
        fidelity: 'visual',
        keywords: ['tft', 'colour', 'spi', 'display'],
        accent: '#a34a3a',
        code: 'TFT',
        note: 'SPI display protocol is not modelled yet.',
      }),
      base('wokwi-led-ring', 'NeoPixel ring', 'RING', '16 addressable RGB LEDs on a ring.', 'displays', 'wokwi-led-ring', ['GND', 'VCC', 'DIN', 'DOUT'], { kind: 'neopixel', pixels: 16 }, {
        defaults: { pixels: 16 },
        keywords: ['neopixel', 'ws2812', 'rgb', 'ring'],
        accent: '#a34a3a',
        code: 'RING',
      }),
      base('wokwi-neopixel', 'NeoPixel', 'NP', 'Single addressable RGB LED.', 'outputs', 'wokwi-neopixel', ['VDD', 'DOUT', 'VSS', 'DIN'], { kind: 'neopixel', pixels: 1 }, {
        defaults: { pixels: 1 },
        keywords: ['neopixel', 'ws2812', 'rgb'],
        accent: '#a34a3a',
        code: 'NP',
      }),
      base('wokwi-neopixel-matrix', 'NeoPixel matrix', 'MTX', '8×8 addressable RGB matrix.', 'displays', 'wokwi-neopixel-matrix', ['GND', 'VCC', 'DIN', 'DOUT'], { kind: 'neopixel', pixels: 64 }, {
        defaults: { pixels: 64 },
        keywords: ['neopixel', 'ws2812', 'matrix', 'rgb'],
        accent: '#a34a3a',
        code: 'MTX',
      }),
      base('wokwi-stepper-motor', 'Stepper motor', 'STEP', 'Four-wire bipolar stepper. Visual model.', 'motion', 'wokwi-stepper-motor', ['A-', 'A+', 'B+', 'B-'], { kind: 'passive' }, {
        fidelity: 'visual',
        keywords: ['stepper', 'motor'],
        accent: '#8a5a2b',
        code: 'STEP',
        note: 'Stepper phase decoding is not modelled yet.',
      }),
      base('wokwi-biaxial-stepper', 'Biaxial stepper', 'STEP', 'Two-axis stepper assembly. Visual model.', 'motion', 'wokwi-biaxial-stepper', ['A1-', 'A1+', 'B1+', 'B1-', 'A2-', 'A2+', 'B2+', 'B2-'], { kind: 'passive' }, {
        fidelity: 'visual',
        keywords: ['stepper', 'motor', 'xy'],
        accent: '#8a5a2b',
        code: 'STEP',
        note: 'Stepper phase decoding is not modelled yet.',
      }),
      base('wokwi-pir-motion-sensor', 'PIR motion', 'PIR', 'Passive infrared motion detector. Toggle motion in the inspector.', 'sensors', 'wokwi-pir-motion-sensor', ['VCC', 'OUT', 'GND'], { kind: 'digital-sensor', outPin: 'OUT', activeHigh: true }, {
        defaults: { ...DIGITAL_SENSOR_DEFAULTS },
        properties: [activeProperty],
        keywords: ['motion', 'presence', 'hc-sr501'],
        accent: '#2f6f6b',
        code: 'PIR',
      }),
      base('wokwi-flame-sensor', 'Flame sensor', 'FLAME', 'Infrared flame detector with analogue and digital outputs.', 'sensors', 'wokwi-flame-sensor', ['VCC', 'GND', 'DOUT', 'AOUT'], { kind: 'analog-sensor', outPin: 'AOUT', digitalPin: 'DOUT', invertDigital: true }, {
        defaults: { ...ANALOG_SENSOR_DEFAULTS },
        properties: [levelProperty, thresholdProperty],
        keywords: ['fire', 'flame', 'infrared'],
        accent: '#a34a3a',
        code: 'FLAME',
      }),
      base('wokwi-gas-sensor', 'Gas sensor', 'GAS', 'Analogue gas sensor module with a digital trip output.', 'sensors', 'wokwi-gas-sensor', ['AOUT', 'DOUT', 'GND', 'VCC'], { kind: 'analog-sensor', outPin: 'AOUT', digitalPin: 'DOUT' }, {
        defaults: { ...ANALOG_SENSOR_DEFAULTS },
        properties: [levelProperty, thresholdProperty],
        keywords: ['gas', 'smoke', 'mq'],
        accent: '#4b5a63',
        code: 'GAS',
      }),
      base('wokwi-small-sound-sensor', 'Sound sensor', 'SND', 'Microphone module with analogue and digital outputs.', 'sensors', 'wokwi-small-sound-sensor', ['AOUT', 'GND', 'VCC', 'DOUT'], { kind: 'analog-sensor', outPin: 'AOUT', digitalPin: 'DOUT' }, {
        defaults: { ...ANALOG_SENSOR_DEFAULTS },
        properties: [levelProperty, thresholdProperty],
        keywords: ['sound', 'microphone', 'clap'],
        accent: '#375f6b',
        code: 'SND',
      }),
      base('wokwi-big-sound-sensor', 'Big sound', 'SND', 'Larger microphone module with adjustable sensitivity.', 'sensors', 'wokwi-big-sound-sensor', ['AOUT', 'GND', 'VCC', 'DOUT'], { kind: 'analog-sensor', outPin: 'AOUT', digitalPin: 'DOUT' }, {
        defaults: { ...ANALOG_SENSOR_DEFAULTS },
        properties: [levelProperty, thresholdProperty],
        keywords: ['sound', 'microphone', 'clap'],
        accent: '#375f6b',
        code: 'SND',
      }),
      base('wokwi-heart-beat-sensor', 'Heartbeat', 'BPM', 'Pulse sensor that outputs a digital beat.', 'sensors', 'wokwi-heart-beat-sensor', ['GND', 'VCC', 'OUT'], { kind: 'heartbeat', outPin: 'OUT' }, {
        defaults: { bpm: 72 },
        properties: [{ key: 'bpm', label: 'Heart rate', control: 'range', min: 40, max: 160, step: 1, unit: 'bpm' }],
        keywords: ['heart', 'pulse', 'bpm'],
        accent: '#a34a3a',
        code: 'BPM',
      }),
      base('wokwi-ntc-temperature-sensor', 'NTC temperature', 'NTC', 'Analogue thermistor module.', 'sensors', 'wokwi-ntc-temperature-sensor', ['GND', 'VCC', 'OUT'], { kind: 'analog-sensor', outPin: 'OUT' }, {
        defaults: { level: 40 },
        properties: [levelProperty],
        keywords: ['temperature', 'thermistor'],
        accent: '#a34a3a',
        code: 'NTC',
      }),
      base('wokwi-photoresistor-sensor', 'Light sensor', 'LDR', 'Photoresistor module with analogue and digital outputs.', 'sensors', 'wokwi-photoresistor-sensor', ['VCC', 'GND', 'DO', 'AO'], { kind: 'analog-sensor', outPin: 'AO', digitalPin: 'DO' }, {
        defaults: { ...ANALOG_SENSOR_DEFAULTS },
        properties: [levelProperty, thresholdProperty],
        keywords: ['light', 'ldr', 'photoresistor'],
        accent: '#c98a2b',
        code: 'LDR',
      }),
      base('wokwi-tilt-switch', 'Tilt switch', 'TILT', 'Ball tilt sensor. Flip it in the inspector.', 'sensors', 'wokwi-tilt-switch', ['GND', 'VCC', 'OUT'], { kind: 'digital-sensor', outPin: 'OUT', activeHigh: true }, {
        defaults: { ...DIGITAL_SENSOR_DEFAULTS },
        properties: [activeProperty],
        keywords: ['tilt', 'ball', 'orientation'],
        accent: '#4b5a63',
        code: 'TILT',
      }),
      base('wokwi-hc-sr04', 'Ultrasonic HC-SR04', 'SONAR', 'Trig/echo ultrasonic distance sensor. Distance is set in the inspector.', 'sensors', 'wokwi-hc-sr04', ['VCC', 'TRIG', 'ECHO', 'GND'], { kind: 'hc-sr04' }, {
        defaults: { distance: 30 },
        properties: [{ key: 'distance', label: 'Obstacle', control: 'range', min: 2, max: 400, step: 1, unit: 'cm' }],
        keywords: ['distance', 'ultrasonic', 'range'],
        accent: '#375f6b',
        code: 'SONAR',
      }),
      base('wokwi-dht22', 'DHT22', 'DHT', 'Temperature and humidity sensor with one-wire timing.', 'sensors', 'wokwi-dht22', ['VCC', 'SDA', 'NC', 'GND'], { kind: 'dht22' }, {
        defaults: { temperature: 24, humidity: 55 },
        properties: [
          { key: 'temperature', label: 'Temperature', control: 'range', min: -10, max: 60, step: 0.1, unit: '°C' },
          { key: 'humidity', label: 'Humidity', control: 'range', min: 0, max: 100, step: 0.1, unit: '%' },
        ],
        keywords: ['temperature', 'humidity', 'dht'],
        accent: '#2f6f6b',
        code: 'DHT',
      }),
      base('wokwi-mpu6050', 'MPU6050', 'IMU', 'Accelerometer and gyroscope on I²C. Visual model.', 'motion', 'wokwi-mpu6050', ['INT', 'AD0', 'XCL', 'XDA', 'SDA', 'SCL', 'GND', 'VCC'], { kind: 'passive' }, {
        fidelity: 'visual',
        keywords: ['imu', 'accelerometer', 'gyro', 'i2c'],
        accent: '#4b5a63',
        code: 'IMU',
        note: 'I²C protocol model not implemented yet.',
      }),
      base('wokwi-hx711', 'HX711 load cell', 'HX711', 'Load-cell amplifier. Visual model.', 'sensors', 'wokwi-hx711', ['VCC', 'DT', 'SCK', 'GND'], { kind: 'passive' }, {
        fidelity: 'visual',
        keywords: ['weight', 'scale', 'load cell'],
        accent: '#8a5a2b',
        code: 'HX711',
        note: 'HX711 protocol model not implemented yet.',
      }),
      base('wokwi-ds1307', 'DS1307 RTC', 'RTC', 'Real-time clock on I²C. Visual model.', 'connectivity', 'wokwi-ds1307', ['GND', '5V', 'SDA', 'SCL', 'SQW'], { kind: 'passive' }, {
        fidelity: 'visual',
        keywords: ['clock', 'time', 'i2c'],
        accent: '#375f6b',
        code: 'RTC',
        note: 'I²C protocol model not implemented yet.',
      }),
      base('wokwi-microsd-card', 'microSD card', 'SD', 'SPI microSD breakout. Visual model.', 'connectivity', 'wokwi-microsd-card', ['CD', 'DO', 'GND', 'SCK', 'VCC', 'DI', 'CS'], { kind: 'passive' }, {
        fidelity: 'visual',
        keywords: ['storage', 'sd', 'spi'],
        accent: '#4b5a63',
        code: 'SD',
        note: 'SPI storage model not implemented yet.',
      }),
      base('wokwi-ir-receiver', 'IR receiver', 'IR', '38 kHz infrared receiver. Visual model.', 'connectivity', 'wokwi-ir-receiver', ['GND', 'VCC', 'DAT'], { kind: 'passive' }, {
        fidelity: 'visual',
        keywords: ['infrared', 'remote'],
        accent: '#4b5a63',
        code: 'IR',
        note: 'NEC decoding is not modelled yet.',
      }),
      base('wokwi-ir-remote', 'IR remote', 'REMOTE', 'Handheld remote control. Visual model.', 'connectivity', 'wokwi-ir-remote', [], { kind: 'passive' }, {
        fidelity: 'visual',
        keywords: ['infrared', 'remote', 'nec'],
        accent: '#4b5a63',
        code: 'REMOTE',
        note: 'Pair with the IR receiver once NEC decoding is added.',
      }),
      ...analogSensors,
      ...digitalSensorList,
      ...connectivity,
      ...outputModules,
    ] as PartDefinition[]
  ).map((definition) => [definition.type, definition]),
);

export const PALETTE_ORDER: readonly string[] = Object.keys(PART_DEFS);

export const LED_COLORS = LED_COLOR_VALUES;
export const RESISTOR_VALUES = RESISTOR_VALUE_VALUES;

export function getPartDef(type: string): PartDefinition {
  const definition = PART_DEFS[type];
  if (!definition) throw new Error(`Unknown part type: ${type}`);
  return definition;
}

export function isPartType(value: string): boolean {
  return Object.prototype.hasOwnProperty.call(PART_DEFS, value);
}

export function partsInCategory(category: PartCategory): PartDefinition[] {
  return Object.values(PART_DEFS).filter((definition) => definition.category === category);
}

export const PART_COUNT = Object.keys(PART_DEFS).length;
