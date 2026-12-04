/**
 * Sample projects for the whole catalogue.
 *
 * Every entry is a complete project: a Uno, the parts it needs, the wires
 * between them and a sketch that really does something with the part. The
 * sketches are compiled by `scripts/verify-samples.mjs`, so a broken sample
 * fails the verification run instead of the user.
 *
 * The wiring follows the simulation model in `src/simulation/worker.ts`:
 * a lamp needs a driven anode and a ground cathode, a relay needs a driven
 * coil, a module needs its supply and ground, and so on.
 */

import { PART_DEFS, type PartDefinition } from './parts';
import type { PartInstance, Project, PropertyValue, Wire } from './types';

export type SampleLevel = 'starter' | 'everyday' | 'advanced';

export interface Sample {
  id: string;
  name: string;
  description: string;
  /** Part type the sample is built around. */
  partType: string;
  partLabel: string;
  category: string;
  fidelity: string;
  level: SampleLevel;
  tags: string[];
  create: () => Project;
}

/** A wire, written as `from part, from pin, to part, to pin`. */
type Link = [string, string, string, string];

interface Draft {
  name: string;
  description: string;
  level: SampleLevel;
  tags: string[];
  parts: PartInstance[];
  links: Link[];
  sketch: string;
}

const BOARD = 'uno1';

const RED = '#c7472f';
const BLACK = '#2b2b28';
const GREEN = '#3c7a57';
const YELLOW = '#d7a33d';

function L(fromPart: string, fromPin: string, toPart: string, toPin: string): Link {
  return [fromPart, fromPin, toPart, toPin];
}

/** A part on the bench, with the catalogue defaults filled in. */
function part(
  id: string,
  type: string,
  x: number,
  y: number,
  properties: Record<string, PropertyValue> = {},
): PartInstance {
  const definition = PART_DEFS[type];
  return {
    id,
    type,
    x,
    y,
    rotation: 0,
    properties: { ...(definition?.defaults ?? {}), ...properties },
  };
}

/** Spreads the parts of a sample over the free space next to the board. */
function place(index: number): { x: number; y: number } {
  const column = index % 3;
  const row = Math.floor(index / 3);
  return { x: 380 + column * 170, y: 70 + row * 150 };
}

function colourFor(link: Link): string {
  const pins = [link[1], link[3]];
  if (pins.some((pin) => pin.startsWith('GND'))) return BLACK;
  if (pins.some((pin) => pin === '5V')) return RED;
  if (pins.some((pin) => pin.startsWith('A'))) return YELLOW;
  return GREEN;
}

function buildProject(draft: Draft): Project {
  const wires: Wire[] = draft.links.map((link, index) => ({
    id: `w${index + 1}`,
    from: { part: link[0], pin: link[1] },
    to: { part: link[2], pin: link[3] },
    color: colourFor(link),
  }));
  return {
    schemaVersion: 1,
    name: draft.name,
    board: { id: BOARD, type: 'arduino-uno', x: 50, y: 70, rotation: 0 },
    parts: draft.parts,
    wires,
    sketch: draft.sketch,
  };
}

/* ------------------------------------------------------------------ */
/* Sketch building blocks                                              */
/* ------------------------------------------------------------------ */

/**
 * A part label pasted into a sketch as a C string literal. Labels come from
 * the catalogue and may contain quotes (`TFT 2.4"`), so both the quote and
 * the backslash are escaped before the sketch is compiled.
 */
function cstr(label: string): string {
  return label.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function ledBlink(pin: number, label = 'LED'): string {
  return `const int ledPin = ${pin};

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
  Serial.println("${cstr(label)} blinking on pin ${pin}");
}

void loop() {
  digitalWrite(ledPin, HIGH);
  delay(500);
  digitalWrite(ledPin, LOW);
  delay(500);
}
`;
}

function ledFade(pin: number): string {
  return `const int ledPin = ${pin};

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  for (int level = 0; level <= 255; level += 5) {
    analogWrite(ledPin, level);
    delay(12);
  }
  for (int level = 255; level >= 0; level -= 5) {
    analogWrite(ledPin, level);
    delay(12);
  }
}
`;
}

function serialEcho(pin: number): string {
  return `const int buttonPin = ${pin};

void setup() {
  pinMode(buttonPin, INPUT_PULLUP);
  Serial.begin(9600);
  Serial.println("Press the button to send a line");
}

void loop() {
  if (digitalRead(buttonPin) == LOW) {
    Serial.println("hello from the bench");
    delay(400);
  }
}
`;
}

function i2cScan(): string {
  return `#include <Wire.h>

void setup() {
  Serial.begin(9600);
  Wire.begin();
  Serial.println("Scanning the I2C bus");
  for (uint8_t address = 1; address < 127; address++) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) {
      Serial.print("device found at 0x");
      if (address < 16) Serial.print("0");
      Serial.println(address, HEX);
    }
  }
  Serial.println("scan finished");
}

void loop() {
  delay(2000);
}
`;
}

function i2cRegister(address: string, register: string, label: string): string {
  return `#include <Wire.h>

const uint8_t deviceAddress = ${address};
const uint8_t dataRegister = ${register};

uint8_t readRegister(uint8_t reg) {
  Wire.beginTransmission(deviceAddress);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return 0;
  if (Wire.requestFrom(deviceAddress, (uint8_t)1) != 1) return 0;
  return Wire.read();
}

void setup() {
  Serial.begin(9600);
  Wire.begin();
  Serial.println("${cstr(label)} ready");
}

void loop() {
  uint8_t value = readRegister(dataRegister);
  Serial.print("${cstr(label)} register 0x");
  Serial.print(dataRegister, HEX);
  Serial.print(" = 0x");
  Serial.println(value, HEX);
  delay(1000);
}
`;
}

function spiTransfer(command: string, label: string): string {
  return `#include <SPI.h>

const uint8_t chipSelect = 10;
const uint8_t command = ${command};

void setup() {
  Serial.begin(9600);
  pinMode(chipSelect, OUTPUT);
  digitalWrite(chipSelect, HIGH);
  SPI.begin();
  Serial.println("${cstr(label)} ready");
}

void loop() {
  digitalWrite(chipSelect, LOW);
  uint8_t answer = SPI.transfer(command);
  digitalWrite(chipSelect, HIGH);
  Serial.print("${cstr(label)} answered 0x");
  Serial.println(answer, HEX);
  delay(1000);
}
`;
}

function serialAt(command: string, label: string): string {
  return `#include <SoftwareSerial.h>

SoftwareSerial link(8, 9);

void setup() {
  Serial.begin(9600);
  link.begin(9600);
  Serial.println("sending to ${cstr(label)}");
  link.println("${command}");
  delay(600);
}

void loop() {
  while (link.available()) {
    Serial.write(link.read());
  }
  delay(50);
}
`;
}

/* ------------------------------------------------------------------ */
/* Per part builders                                                   */
/* ------------------------------------------------------------------ */

function buildLed(def: PartDefinition): Draft[] {
  const led = part('led1', def.type, ...Object.values(place(0)) as [number, number], {
    color: 'red',
  });
  const resistor = part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], {
    value: '220',
  });
  return [
    {
      name: 'LED blink',
      description: 'A 220 ohm resistor and an LED on pin 13, flashing once a second.',
      level: 'starter',
      tags: ['led', 'output', 'blink'],
      parts: [resistor, led],
      links: [L(BOARD, '13', 'r1', '1'), L('r1', '2', 'led1', 'A'), L('led1', 'C', BOARD, 'GND.2')],
      sketch: ledBlink(13, 'LED'),
    },
    {
      name: 'LED fade',
      description: 'The same lamp dimmed and brightened with PWM on pin 9.',
      level: 'starter',
      tags: ['led', 'pwm', 'fade'],
      parts: [
        part('r1', 'wokwi-resistor', ...Object.values(place(0)) as [number, number], { value: '220' }),
        part('led1', def.type, ...Object.values(place(1)) as [number, number], { color: 'green' }),
      ],
      links: [L(BOARD, '9', 'r1', '1'), L('r1', '2', 'led1', 'A'), L('led1', 'C', BOARD, 'GND.1')],
      sketch: ledFade(9),
    },
    {
      name: 'LED reacts to the serial monitor',
      description: 'Type a line in the serial monitor and the lamp answers.',
      level: 'everyday',
      tags: ['led', 'serial'],
      parts: [
        part('r1', 'wokwi-resistor', ...Object.values(place(0)) as [number, number], { value: '220' }),
        part('led1', def.type, ...Object.values(place(1)) as [number, number], { color: 'blue' }),
      ],
      links: [L(BOARD, '8', 'r1', '1'), L('r1', '2', 'led1', 'A'), L('led1', 'C', BOARD, 'GND.1')],
      sketch: `const int ledPin = 8;

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
  Serial.println("Say hello");
}

void loop() {
  if (Serial.available()) {
    while (Serial.available()) Serial.read();
    digitalWrite(ledPin, HIGH);
    delay(120);
    digitalWrite(ledPin, LOW);
  }
}
`,
    },
  ];
}

function buildRgbLed(def: PartDefinition): Draft[] {
  const parts = [
    part('r1', 'wokwi-resistor', ...Object.values(place(0)) as [number, number], { value: '220' }),
    part('r2', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
    part('r3', 'wokwi-resistor', ...Object.values(place(2)) as [number, number], { value: '220' }),
    part('rgb1', def.type, ...Object.values(place(3)) as [number, number]),
  ];
  const links = [
    L(BOARD, '9', 'r1', '1'),
    L('r1', '2', 'rgb1', 'R'),
    L(BOARD, '10', 'r2', '1'),
    L('r2', '2', 'rgb1', 'G'),
    L(BOARD, '11', 'r3', '1'),
    L('r3', '2', 'rgb1', 'B'),
    L('rgb1', 'COM', BOARD, 'GND.1'),
  ];
  return [
    {
      name: 'RGB colour mixer',
      description: 'Red, green and blue channels on pins 9 to 11 with a common cathode.',
      level: 'starter',
      tags: ['rgb', 'colour'],
      parts,
      links,
      sketch: `const int redPin = 9;
const int greenPin = 10;
const int bluePin = 11;

void setup() {
  pinMode(redPin, OUTPUT);
  pinMode(greenPin, OUTPUT);
  pinMode(bluePin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(redPin, HIGH);
  digitalWrite(greenPin, LOW);
  digitalWrite(bluePin, LOW);
  delay(700);
  digitalWrite(redPin, LOW);
  digitalWrite(greenPin, HIGH);
  digitalWrite(bluePin, LOW);
  delay(700);
  digitalWrite(redPin, LOW);
  digitalWrite(greenPin, LOW);
  digitalWrite(bluePin, HIGH);
  delay(700);
}
`,
    },
    {
      name: 'RGB rainbow',
      description: 'The three channels fade through a colour wheel.',
      level: 'everyday',
      tags: ['rgb', 'pwm'],
      parts,
      links,
      sketch: `const int redPin = 9;
const int greenPin = 10;
const int bluePin = 11;

void setup() {
  pinMode(redPin, OUTPUT);
  pinMode(greenPin, OUTPUT);
  pinMode(bluePin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  for (int step = 0; step < 360; step += 5) {
    analogWrite(redPin, (step < 120) ? map(step, 0, 120, 255, 0) : map(step, 240, 360, 0, 255));
    analogWrite(greenPin, (step < 120) ? 0 : (step < 240 ? map(step, 120, 240, 0, 255) : 0));
    analogWrite(bluePin, (step < 240) ? 0 : map(step, 240, 360, 0, 255));
    delay(20);
  }
}
`,
    },
  ];
}

function buildResistor(def: PartDefinition): Draft[] {
  return [
    {
      name: 'Resistor voltage divider',
      description: 'Two 10 k resistors split the supply, so A0 reads 2.5 V.',
      level: 'everyday',
      tags: ['resistor', 'divider', 'analogue'],
      parts: [
        part('r1', def.type, ...Object.values(place(0)) as [number, number], { value: '10000' }),
        part('r2', def.type, ...Object.values(place(1)) as [number, number], { value: '10000' }),
      ],
      links: [
        L(BOARD, '5V', 'r1', '1'),
        L('r1', '2', 'r2', '1'),
        L('r2', '2', BOARD, 'GND.1'),
      ],
      sketch: `const int sensePin = A0;

void setup() {
  Serial.begin(9600);
  Serial.println("Divider on A0");
}

void loop() {
  int raw = analogRead(sensePin);
  int millivolts = raw * 5000 / 1023;
  Serial.print("raw=");
  Serial.print(raw);
  Serial.print(" mV=");
  Serial.println(millivolts);
  delay(500);
}
`,
    },
    {
      name: 'Resistor as a pull-up',
      description: 'A 10 k resistor pulls pin 2 high, so the pin reads HIGH.',
      level: 'everyday',
      tags: ['resistor', 'pull-up'],
      parts: [part('r1', def.type, ...Object.values(place(0)) as [number, number], { value: '10000' })],
      links: [L(BOARD, '5V', 'r1', '1'), L('r1', '2', BOARD, '2')],
      sketch: `const int sensePin = 2;

void setup() {
  pinMode(sensePin, INPUT);
  Serial.begin(9600);
}

void loop() {
  Serial.print("pin 2 is ");
  Serial.println(digitalRead(sensePin) ? "HIGH" : "LOW");
  delay(500);
}
`,
    },
  ];
}

function buildButton(def: PartDefinition): Draft[] {
  const parts = [
    part('btn1', def.type, ...Object.values(place(0)) as [number, number], { label: 'PRESS' }),
    part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
    part('led1', 'wokwi-led', ...Object.values(place(2)) as [number, number], { color: 'green' }),
  ];
  const links = [
    L(BOARD, '2', 'btn1', '1.l'),
    L('btn1', '2.r', BOARD, 'GND.1'),
    L(BOARD, '13', 'r1', '1'),
    L('r1', '2', 'led1', 'A'),
    L('led1', 'C', BOARD, 'GND.2'),
  ];
  return [
    {
      name: 'Button lights the LED',
      description: 'Pressing the button lights the lamp on pin 13.',
      level: 'starter',
      tags: ['button', 'input'],
      parts,
      links,
      sketch: `const int buttonPin = 2;
const int ledPin = 13;

void setup() {
  pinMode(buttonPin, INPUT_PULLUP);
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool pressed = digitalRead(buttonPin) == LOW;
  digitalWrite(ledPin, pressed ? HIGH : LOW);
  Serial.println(pressed ? "pressed" : "released");
  delay(200);
}
`,
    },
    {
      name: 'Button toggles the LED',
      description: 'Every press flips the lamp, so it stays where you left it.',
      level: 'everyday',
      tags: ['button', 'toggle'],
      parts,
      links,
      sketch: `const int buttonPin = 2;
const int ledPin = 13;
bool lampOn = false;
bool lastState = HIGH;

void setup() {
  pinMode(buttonPin, INPUT_PULLUP);
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool state = digitalRead(buttonPin);
  if (state == LOW && lastState == HIGH) {
    lampOn = !lampOn;
    digitalWrite(ledPin, lampOn ? HIGH : LOW);
    Serial.println(lampOn ? "lamp on" : "lamp off");
    delay(250);
  }
  lastState = state;
}
`,
    },
  ];
}

function buildSwitch(def: PartDefinition): Draft[] {
  return [
    {
      name: 'Slide switch reads 5 V or GND',
      description: 'The common pole of the switch feeds pin 2.',
      level: 'starter',
      tags: ['switch', 'input'],
      parts: [part('sw1', def.type, ...Object.values(place(0)) as [number, number], { position: 0 })],
      links: [
        L('sw1', '2', BOARD, '2'),
        L('sw1', '1', BOARD, 'GND.1'),
        L('sw1', '3', BOARD, '5V'),
      ],
      sketch: `const int switchPin = 2;

void setup() {
  pinMode(switchPin, INPUT);
  Serial.begin(9600);
}

void loop() {
  Serial.print("switch is ");
  Serial.println(digitalRead(switchPin) ? "HIGH" : "LOW");
  delay(400);
}
`,
    },
    {
      name: 'Slide switch drives the lamp',
      description: 'Moving the switch changes the cathode of the LED.',
      level: 'everyday',
      tags: ['switch', 'output'],
      parts: [
        part('sw1', def.type, ...Object.values(place(0)) as [number, number], { position: 0 }),
        part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
        part('led1', 'wokwi-led', ...Object.values(place(2)) as [number, number], { color: 'yellow' }),
      ],
      links: [
        L(BOARD, '13', 'r1', '1'),
        L('r1', '2', 'led1', 'A'),
        L('led1', 'C', 'sw1', '2'),
        L('sw1', '1', BOARD, 'GND.1'),
        L('sw1', '3', BOARD, '5V'),
      ],
      sketch: `const int ledPin = 13;

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(ledPin, HIGH);
  Serial.println("lamp follows the switch");
  delay(1000);
}
`,
    },
  ];
}

function buildDip(def: PartDefinition): Draft[] {
  const boardPins = ['2', '3', '4', '5', '6', '7', '8', '9'];
  const links: Link[] = [];
  for (let index = 0; index < 8; index++) {
    links.push(L('dip1', `${index + 1}a`, BOARD, boardPins[index]));
    links.push(L('dip1', `${index + 1}b`, BOARD, 'GND.1'));
  }
  return [
    {
      name: 'Read eight DIP switches',
      description: 'Every switch of the bank is read on pins 2 to 9.',
      level: 'starter',
      tags: ['dip', 'switch', 'input'],
      parts: [part('dip1', def.type, ...Object.values(place(0)) as [number, number], { values: '00000000' })],
      links,
      sketch: `const int switchPins[8] = {2, 3, 4, 5, 6, 7, 8, 9};

void setup() {
  for (int index = 0; index < 8; index++) {
    pinMode(switchPins[index], INPUT_PULLUP);
  }
  Serial.begin(9600);
}

void loop() {
  int value = 0;
  for (int index = 0; index < 8; index++) {
    if (digitalRead(switchPins[index]) == LOW) {
      value |= (1 << index);
    }
  }
  Serial.print("bank = ");
  Serial.println(value);
  delay(300);
}
`,
    },
    {
      name: 'DIP switch drives a lamp',
      description: 'The first switch of the bank lights the LED on pin 13.',
      level: 'everyday',
      tags: ['dip', 'led'],
      parts: [
        part('dip1', def.type, ...Object.values(place(0)) as [number, number], { values: '10000000' }),
        part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
        part('led1', 'wokwi-led', ...Object.values(place(2)) as [number, number], { color: 'red' }),
      ],
      links: [
        L('dip1', '1a', BOARD, '2'),
        L('dip1', '1b', BOARD, 'GND.1'),
        L(BOARD, '13', 'r1', '1'),
        L('r1', '2', 'led1', 'A'),
        L('led1', 'C', BOARD, 'GND.2'),
      ],
      sketch: `const int switchPin = 2;
const int ledPin = 13;

void setup() {
  pinMode(switchPin, INPUT_PULLUP);
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool on = digitalRead(switchPin) == LOW;
  digitalWrite(ledPin, on ? HIGH : LOW);
  Serial.println(on ? "switch is on" : "switch is off");
  delay(250);
}
`,
    },
  ];
}

function buildPot(def: PartDefinition): Draft[] {
  const isSlider = def.sim.kind === 'pot' && def.sim.max === 100;
  const parts = [
    part('pot1', def.type, ...Object.values(place(0)) as [number, number], {
      value: isSlider ? 50 : 512,
    }),
    part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
    part('led1', 'wokwi-led', ...Object.values(place(2)) as [number, number], { color: 'orange' }),
  ];
  const links = [
    L(BOARD, '5V', 'pot1', 'VCC'),
    L(BOARD, 'GND.1', 'pot1', 'GND'),
    L('pot1', 'SIG', BOARD, 'A0'),
    L(BOARD, '9', 'r1', '1'),
    L('r1', '2', 'led1', 'A'),
    L('led1', 'C', BOARD, 'GND.2'),
  ];
  const scale = isSlider
    ? `  int position = map(raw, 0, 1023, 0, 100);
  analogWrite(ledPin, map(position, 0, 100, 0, 255));`
    : `  analogWrite(ledPin, map(raw, 0, 1023, 0, 255));`;
  return [
    {
      name: isSlider ? 'Fader dims the lamp' : 'Knob dims the lamp',
      description: isSlider
        ? 'The linear fader on A0 sets the brightness of the lamp on pin 9.'
        : 'The knob on A0 sets the brightness of the lamp on pin 9.',
      level: 'starter',
      tags: ['pot', 'pwm', 'analogue'],
      parts,
      links,
      sketch: `const int knobPin = A0;
const int ledPin = 9;

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(knobPin);
${scale}
  Serial.print("raw=");
  Serial.println(raw);
  delay(120);
}
`,
    },
    {
      name: isSlider ? 'Fader readout' : 'Knob threshold alarm',
      description: isSlider
        ? 'The fader position is printed as a percentage from 0 to 100.'
        : 'Crossing 600 on the knob turns the warning lamp on.',
      level: 'everyday',
      tags: ['pot', 'threshold'],
      parts,
      links,
      sketch: isSlider
        ? `const int knobPin = A0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(knobPin);
  int position = map(raw, 0, 1023, 0, 100);
  Serial.print("fader=");
  Serial.print(position);
  Serial.println("%");
  delay(200);
}
`
        : `const int knobPin = A0;
const int ledPin = 9;

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(knobPin);
  bool tooHigh = raw > 600;
  digitalWrite(ledPin, tooHigh ? HIGH : LOW);
  Serial.print("knob=");
  Serial.print(raw);
  Serial.println(tooHigh ? " over the limit" : " under the limit");
  delay(200);
}
`,
    },
  ];
}

function buildJoystick(def: PartDefinition): Draft[] {
  return [
    {
      name: 'Joystick directions',
      description: 'The two axes are read on A0 and A1, the click on pin 2.',
      level: 'starter',
      tags: ['joystick', 'analogue'],
      parts: [part('joy1', def.type, ...Object.values(place(0)) as [number, number], { x: 0, y: 0 })],
      links: [
        L(BOARD, '5V', 'joy1', 'VCC'),
        L(BOARD, 'GND.1', 'joy1', 'GND'),
        L('joy1', 'HORZ', BOARD, 'A0'),
        L('joy1', 'VERT', BOARD, 'A1'),
        L('joy1', 'SEL', BOARD, '2'),
      ],
      sketch: `const int xPin = A0;
const int yPin = A1;
const int buttonPin = 2;

void setup() {
  pinMode(buttonPin, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  int x = analogRead(xPin) - 512;
  int y = analogRead(yPin) - 512;
  Serial.print("x=");
  Serial.print(x);
  Serial.print(" y=");
  Serial.print(y);
  Serial.print(digitalRead(buttonPin) == LOW ? " click" : " ");
  Serial.println();
  delay(150);
}
`,
    },
    {
      name: 'Joystick click switches the lamp',
      description: 'Pushing the stick toggles the lamp on pin 9.',
      level: 'everyday',
      tags: ['joystick', 'toggle'],
      parts: [
        part('joy1', def.type, ...Object.values(place(0)) as [number, number], { x: 0, y: 0 }),
        part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
        part('led1', 'wokwi-led', ...Object.values(place(2)) as [number, number], { color: 'blue' }),
      ],
      links: [
        L(BOARD, '5V', 'joy1', 'VCC'),
        L(BOARD, 'GND.1', 'joy1', 'GND'),
        L('joy1', 'HORZ', BOARD, 'A0'),
        L('joy1', 'VERT', BOARD, 'A1'),
        L('joy1', 'SEL', BOARD, '2'),
        L(BOARD, '9', 'r1', '1'),
        L('r1', '2', 'led1', 'A'),
        L('led1', 'C', BOARD, 'GND.1'),
      ],
      sketch: `const int buttonPin = 2;
const int ledPin = 9;
bool lampOn = false;
bool lastState = HIGH;

void setup() {
  pinMode(buttonPin, INPUT_PULLUP);
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool state = digitalRead(buttonPin);
  if (state == LOW && lastState == HIGH) {
    lampOn = !lampOn;
    digitalWrite(ledPin, lampOn ? HIGH : LOW);
    delay(250);
  }
  lastState = state;
}
`,
    },
  ];
}

function buildKeypad(def: PartDefinition): Draft[] {
  const parts = [part('key1', def.type, ...Object.values(place(0)) as [number, number])];
  const links: Link[] = [];
  const rows = ['9', '8', '7', '6'];
  const columns = ['5', '4', '3', '2'];
  for (let index = 0; index < 4; index++) {
    links.push(L(BOARD, rows[index], 'key1', `R${index + 1}`));
    links.push(L(BOARD, columns[index], 'key1', `C${index + 1}`));
  }
  return [
    {
      name: 'Keypad reader',
      description: 'The Keypad library scans the matrix and prints every key.',
      level: 'starter',
      tags: ['keypad', 'matrix'],
      parts,
      links,
      sketch: `#include <Keypad.h>

const byte rowPins[4] = {9, 8, 7, 6};
const byte colPins[4] = {5, 4, 3, 2};
char keymap[4][4] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
Keypad keypad(makeKeymap(keymap), rowPins, colPins, 4, 4);

void setup() {
  keypad.begin(makeKeymap(keymap));
  Serial.begin(9600);
  Serial.println("Keypad ready");
}

void loop() {
  char key = keypad.getKey();
  if (key) {
    Serial.print("key=");
    Serial.println(key);
  }
}
`,
    },
    {
      name: 'Keypad code lock',
      description: 'The code 1234 opens the lamp, any other key resets it.',
      level: 'advanced',
      tags: ['keypad', 'lock'],
      parts: [
        ...parts,
        part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
        part('led1', 'wokwi-led', ...Object.values(place(2)) as [number, number], { color: 'green' }),
      ],
      links: [
        ...links,
        L(BOARD, '13', 'r1', '1'),
        L('r1', '2', 'led1', 'A'),
        L('led1', 'C', BOARD, 'GND.1'),
      ],
      sketch: `#include <Keypad.h>

const byte rowPins[4] = {9, 8, 7, 6};
const byte colPins[4] = {5, 4, 3, 2};
char keymap[4][4] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
Keypad keypad(makeKeymap(keymap), rowPins, colPins, 4, 4);

const int ledPin = 13;
String code = "";

void setup() {
  keypad.begin(makeKeymap(keymap));
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
  Serial.println("Enter the code");
}

void loop() {
  char key = keypad.getKey();
  if (!key) return;
  code += key;
  Serial.println(code);
  if (code.length() == 4) {
    if (code == "1234") {
      digitalWrite(ledPin, HIGH);
      Serial.println("unlocked");
    } else {
      Serial.println("wrong code");
    }
    code = "";
    delay(400);
  }
}
`,
    },
  ];
}

function buildBuzzer(def: PartDefinition): Draft[] {
  const parts = [part('buz1', def.type, ...Object.values(place(0)) as [number, number])];
  const links = [L(BOARD, '8', 'buz1', '1'), L('buz1', '2', BOARD, 'GND.1')];
  return [
    {
      name: 'Buzzer beep',
      description: 'A short 440 Hz tone every second.',
      level: 'starter',
      tags: ['buzzer', 'tone'],
      parts,
      links,
      sketch: `const int tonePin = 8;

void setup() {
  pinMode(tonePin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  tone(tonePin, 440, 300);
  delay(1000);
}
`,
    },
    {
      name: 'Buzzer siren',
      description: 'Two alternating tones make a simple alarm.',
      level: 'everyday',
      tags: ['buzzer', 'alarm'],
      parts,
      links,
      sketch: `const int tonePin = 8;

void setup() {
  pinMode(tonePin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  for (int step = 0; step < 4; step++) {
    tone(tonePin, step % 2 == 0 ? 660 : 880, 180);
    delay(200);
  }
  noTone(tonePin);
  delay(600);
}
`,
    },
  ];
}

function buildServo(def: PartDefinition): Draft[] {
  return [
    {
      name: 'Servo sweep',
      description: 'The Servo library turns the horn through 180 degrees.',
      level: 'starter',
      tags: ['servo', 'angle'],
      parts: [part('servo1', def.type, ...Object.values(place(0)) as [number, number], { horn: 'single' })],
      links: [
        L(BOARD, '5V', 'servo1', 'V+'),
        L(BOARD, 'GND.1', 'servo1', 'GND'),
        L(BOARD, '9', 'servo1', 'PWM'),
      ],
      sketch: `#include <Servo.h>

Servo horn;
int angle = 0;
int step = 10;

void setup() {
  horn.attach(9);
  Serial.begin(9600);
}

void loop() {
  horn.write(angle);
  Serial.print("angle=");
  Serial.println(angle);
  angle += step;
  if (angle >= 180 || angle <= 0) {
    step = -step;
    angle = constrain(angle, 0, 180);
  }
  delay(220);
}
`,
    },
    {
      name: 'Knob drives the servo',
      description: 'The knob on A0 sets the angle of the horn.',
      level: 'everyday',
      tags: ['servo', 'pot'],
      parts: [
        part('servo1', def.type, ...Object.values(place(0)) as [number, number], { horn: 'single' }),
        part('pot1', 'wokwi-potentiometer', ...Object.values(place(1)) as [number, number], { value: 512 }),
      ],
      links: [
        L(BOARD, '5V', 'servo1', 'V+'),
        L(BOARD, 'GND.1', 'servo1', 'GND'),
        L(BOARD, '9', 'servo1', 'PWM'),
        L(BOARD, '5V', 'pot1', 'VCC'),
        L(BOARD, 'GND.2', 'pot1', 'GND'),
        L('pot1', 'SIG', BOARD, 'A0'),
      ],
      sketch: `#include <Servo.h>

Servo horn;
const int knobPin = A0;

void setup() {
  horn.attach(9);
  Serial.begin(9600);
}

void loop() {
  int angle = map(analogRead(knobPin), 0, 1023, 0, 180);
  horn.write(angle);
  Serial.print("angle=");
  Serial.println(angle);
  delay(120);
}
`,
    },
  ];
}

function buildRelay(def: PartDefinition): Draft[] {
  const parts = [part('relay1', def.type, ...Object.values(place(0)) as [number, number])];
  const links = [
    L(BOARD, '9', 'relay1', 'COIL1'),
    L('relay1', 'COIL2', BOARD, 'GND.1'),
    L('relay1', 'P1', BOARD, '8'),
    L('relay1', 'NC1', BOARD, 'GND.2'),
    L('relay1', 'NO1', BOARD, '5V'),
  ];
  return [
    {
      name: 'Relay switches a contact',
      description: 'The coil on pin 9 moves the contact, pin 8 reads it back.',
      level: 'everyday',
      tags: ['relay', 'switch'],
      parts,
      links,
      sketch: `const int coilPin = 9;
const int contactPin = 8;

void setup() {
  pinMode(coilPin, OUTPUT);
  pinMode(contactPin, INPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(coilPin, HIGH);
  delay(300);
  Serial.print("contact is ");
  Serial.println(digitalRead(contactPin) ? "CLOSED" : "open");
  digitalWrite(coilPin, LOW);
  delay(700);
}
`,
    },
    {
      name: 'Relay pulse every five seconds',
      description: 'The coil is energised for half a second, five seconds apart.',
      level: 'everyday',
      tags: ['relay', 'timer'],
      parts,
      links,
      sketch: `const int coilPin = 9;

void setup() {
  pinMode(coilPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(coilPin, HIGH);
  Serial.println("relay on");
  delay(500);
  digitalWrite(coilPin, LOW);
  Serial.println("relay off");
  delay(4500);
}
`,
    },
  ];
}

function buildBar(def: PartDefinition): Draft[] {
  const links: Link[] = [];
  for (let channel = 1; channel <= 10; channel++) {
    links.push(L(BOARD, String(channel + 1), 'bar1', `A${channel}`));
    links.push(L('bar1', `C${channel}`, BOARD, 'GND.1'));
  }
  const parts = [part('bar1', def.type, ...Object.values(place(0)) as [number, number])];
  return [
    {
      name: 'LED bar chase',
      description: 'A single lamp runs along the ten segments.',
      level: 'starter',
      tags: ['bar', 'chase'],
      parts,
      links,
      sketch: `const int channelPins[10] = {2, 3, 4, 5, 6, 7, 8, 9, 10, 11};

void setup() {
  for (int index = 0; index < 10; index++) {
    pinMode(channelPins[index], OUTPUT);
  }
  Serial.begin(9600);
}

void loop() {
  for (int index = 0; index < 10; index++) {
    digitalWrite(channelPins[index], HIGH);
    delay(90);
    digitalWrite(channelPins[index], LOW);
  }
}
`,
    },
    {
      name: 'Bar shows the knob',
      description: 'The knob on A0 fills the bar from the bottom up.',
      level: 'everyday',
      tags: ['bar', 'pot'],
      parts: [
        ...parts,
        part('pot1', 'wokwi-potentiometer', ...Object.values(place(1)) as [number, number], { value: 512 }),
      ],
      links: [
        ...links,
        L(BOARD, '5V', 'pot1', 'VCC'),
        L(BOARD, 'GND.2', 'pot1', 'GND'),
        L('pot1', 'SIG', BOARD, 'A0'),
      ],
      sketch: `const int channelPins[10] = {2, 3, 4, 5, 6, 7, 8, 9, 10, 11};
const int knobPin = A0;

void setup() {
  for (int index = 0; index < 10; index++) {
    pinMode(channelPins[index], OUTPUT);
  }
  Serial.begin(9600);
}

void loop() {
  int level = map(analogRead(knobPin), 0, 1023, 0, 10);
  for (int index = 0; index < 10; index++) {
    digitalWrite(channelPins[index], index < level ? HIGH : LOW);
  }
  delay(120);
}
`,
    },
  ];
}

function buildSevenSeg(def: PartDefinition): Draft[] {
  const segmentPins = ['2', '3', '4', '5', '6', '7', '8', '9'];
  const links: Link[] = [];
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'];
  for (let index = 0; index < segmentPins.length; index++) {
    links.push(L(BOARD, segmentPins[index], 'seg1', names[index]));
  }
  links.push(L('seg1', 'COM.1', BOARD, 'GND.1'));
  links.push(L('seg1', 'COM.2', BOARD, 'GND.2'));
  const parts = [part('seg1', def.type, ...Object.values(place(0)) as [number, number], { color: 'red' })];
  return [
    {
      name: 'Seven segment countdown',
      description: 'The digit counts down from nine to zero.',
      level: 'starter',
      tags: ['seven segment', 'display'],
      parts,
      links,
      sketch: `const int segmentPins[8] = {2, 3, 4, 5, 6, 7, 8, 9};
const byte digits[10] = {
  0b0111111, 0b0000110, 0b1011011, 0b1001111, 0b1100110,
  0b1101101, 0b1111101, 0b0000111, 0b1111111, 0b1101111
};

void showDigit(int value) {
  byte pattern = digits[value % 10];
  for (int index = 0; index < 7; index++) {
    digitalWrite(segmentPins[index], (pattern >> index) & 1 ? HIGH : LOW);
  }
  digitalWrite(segmentPins[7], LOW);
}

void setup() {
  for (int index = 0; index < 8; index++) {
    pinMode(segmentPins[index], OUTPUT);
  }
  Serial.begin(9600);
}

void loop() {
  for (int value = 9; value >= 0; value--) {
    showDigit(value);
    Serial.print("digit ");
    Serial.println(value);
    delay(700);
  }
}
`,
    },
    {
      name: 'Seven segment shows the knob',
      description: 'The digit follows the knob on A0.',
      level: 'everyday',
      tags: ['seven segment', 'pot'],
      parts: [
        ...parts,
        part('pot1', 'wokwi-potentiometer', ...Object.values(place(1)) as [number, number], { value: 512 }),
      ],
      links: [
        ...links,
        L(BOARD, '5V', 'pot1', 'VCC'),
        L(BOARD, 'GND.3', 'pot1', 'GND'),
        L('pot1', 'SIG', BOARD, 'A0'),
      ],
      sketch: `const int segmentPins[8] = {2, 3, 4, 5, 6, 7, 8, 9};
const byte digits[10] = {
  0b0111111, 0b0000110, 0b1011011, 0b1001111, 0b1100110,
  0b1101101, 0b1111101, 0b0000111, 0b1111111, 0b1101111
};
const int knobPin = A0;

void showDigit(int value) {
  byte pattern = digits[value % 10];
  for (int index = 0; index < 7; index++) {
    digitalWrite(segmentPins[index], (pattern >> index) & 1 ? HIGH : LOW);
  }
  digitalWrite(segmentPins[7], LOW);
}

void setup() {
  for (int index = 0; index < 8; index++) {
    pinMode(segmentPins[index], OUTPUT);
  }
  Serial.begin(9600);
}

void loop() {
  int value = map(analogRead(knobPin), 0, 1023, 0, 9);
  showDigit(value);
  delay(150);
}
`,
    },
  ];
}

function buildLcd(def: PartDefinition): Draft[] {
  const cols = def.sim.kind === 'lcd' ? def.sim.cols : 16;
  const rows = def.sim.kind === 'lcd' ? def.sim.rows : 2;
  const parts = [part('lcd1', def.type, ...Object.values(place(0)) as [number, number], { backlight: true })];
  const links = [
    L(BOARD, '5V', 'lcd1', 'VDD'),
    L(BOARD, 'GND.1', 'lcd1', 'VSS'),
    L(BOARD, 'GND.2', 'lcd1', 'V0'),
    L(BOARD, 'GND.3', 'lcd1', 'RW'),
    L(BOARD, '12', 'lcd1', 'RS'),
    L(BOARD, '11', 'lcd1', 'E'),
    L(BOARD, '5', 'lcd1', 'D4'),
    L(BOARD, '4', 'lcd1', 'D5'),
    L(BOARD, '3', 'lcd1', 'D6'),
    L(BOARD, '2', 'lcd1', 'D7'),
    L(BOARD, '5V', 'lcd1', 'A'),
    L(BOARD, 'GND.1', 'lcd1', 'K'),
  ];
  return [
    {
      name: 'LCD greeting',
      description: `The LiquidCrystal library writes a greeting on the ${cols}x${rows} display.`,
      level: 'starter',
      tags: ['lcd', 'display', 'text'],
      parts,
      links,
      sketch: `#include <LiquidCrystal.h>

LiquidCrystal lcd(12, 11, 5, 4, 3, 2);

void setup() {
  lcd.begin(${cols}, ${rows});
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("IOTSim bench");
  lcd.setCursor(0, 1);
  lcd.print("LCD is live");
  Serial.begin(9600);
  Serial.println("LCD ready");
}

void loop() {
  delay(1000);
}
`,
    },
    {
      name: 'LCD running counter',
      description: 'The display counts the seconds since the sketch started.',
      level: 'everyday',
      tags: ['lcd', 'counter'],
      parts,
      links,
      sketch: `#include <LiquidCrystal.h>

LiquidCrystal lcd(12, 11, 5, 4, 3, 2);
unsigned long start = 0;

void setup() {
  lcd.begin(${cols}, ${rows});
  Serial.begin(9600);
  start = millis();
}

void loop() {
  unsigned long seconds = (millis() - start) / 1000;
  lcd.setCursor(0, 0);
  lcd.print("uptime");
  lcd.setCursor(0, 1);
  lcd.print(seconds);
  lcd.print(" s");
  delay(250);
}
`,
    },
  ];
}

function buildOled(def: PartDefinition): Draft[] {
  const parts = [part('oled1', def.type, ...Object.values(place(0)) as [number, number])];
  const links = [
    L(BOARD, '5V', 'oled1', 'VIN'),
    L(BOARD, 'GND.1', 'oled1', 'GND'),
    L(BOARD, '3.3V', 'oled1', '3V3'),
    L(BOARD, 'A4', 'oled1', 'DATA'),
    L(BOARD, 'A5', 'oled1', 'CLK'),
    L(BOARD, '7', 'oled1', 'DC'),
    L(BOARD, '8', 'oled1', 'RST'),
    L(BOARD, '9', 'oled1', 'CS'),
  ];
  return [
    {
      name: 'OLED hello',
      description: 'The Adafruit SSD1306 library draws a frame and a line of text.',
      level: 'everyday',
      tags: ['oled', 'i2c', 'display'],
      parts,
      links,
      sketch: `#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);

void setup() {
  Serial.begin(9600);
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(2);
  display.setCursor(0, 0);
  display.println("IOTSim");
  display.setTextSize(1);
  display.setCursor(0, 24);
  display.println("OLED is wired up");
  display.display();
  Serial.println("OLED ready");
}

void loop() {
  delay(1000);
}
`,
    },
    {
      name: 'OLED sensor dashboard',
      description: 'The knob on A0 is drawn as a bar on the OLED.',
      level: 'advanced',
      tags: ['oled', 'pot'],
      parts: [
        ...parts,
        part('pot1', 'wokwi-potentiometer', ...Object.values(place(1)) as [number, number], { value: 512 }),
      ],
      links: [
        ...links,
        L(BOARD, '5V', 'pot1', 'VCC'),
        L(BOARD, 'GND.2', 'pot1', 'GND'),
        L('pot1', 'SIG', BOARD, 'A0'),
      ],
      sketch: `#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
const int knobPin = A0;

void setup() {
  Serial.begin(9600);
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  int value = analogRead(knobPin);
  display.clearDisplay();
  display.setCursor(0, 0);
  display.print("knob ");
  display.println(value);
  display.drawRect(0, 16, 128, 16, SSD1306_WHITE);
  display.fillRect(2, 18, map(value, 0, 1023, 0, 124), 12, SSD1306_WHITE);
  display.display();
  delay(120);
}
`,
    },
  ];
}

function buildTraffic(def: PartDefinition): Draft[] {
  const parts = [part('tl1', def.type, ...Object.values(place(0)) as [number, number])];
  const links = [
    L('tl1', 'GND', BOARD, 'GND.1'),
    L(BOARD, '9', 'tl1', 'R'),
    L(BOARD, '10', 'tl1', 'Y'),
    L(BOARD, '11', 'tl1', 'G'),
  ];
  return [
    {
      name: 'Traffic light cycle',
      description: 'Red, amber and green take turns.',
      level: 'starter',
      tags: ['traffic', 'lamp'],
      parts,
      links,
      sketch: `const int redPin = 9;
const int amberPin = 10;
const int greenPin = 11;

void setup() {
  pinMode(redPin, OUTPUT);
  pinMode(amberPin, OUTPUT);
  pinMode(greenPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(redPin, HIGH);
  delay(1500);
  digitalWrite(redPin, LOW);
  digitalWrite(amberPin, HIGH);
  delay(500);
  digitalWrite(amberPin, LOW);
  digitalWrite(greenPin, HIGH);
  delay(1500);
  digitalWrite(greenPin, LOW);
  delay(500);
}
`,
    },
    {
      name: 'Traffic light warning',
      description: 'All three lamps flash together.',
      level: 'everyday',
      tags: ['traffic', 'warning'],
      parts,
      links,
      sketch: `const int lampPins[3] = {9, 10, 11};

void setup() {
  for (int index = 0; index < 3; index++) {
    pinMode(lampPins[index], OUTPUT);
  }
  Serial.begin(9600);
}

void loop() {
  for (int index = 0; index < 3; index++) {
    digitalWrite(lampPins[index], HIGH);
  }
  delay(250);
  for (int index = 0; index < 3; index++) {
    digitalWrite(lampPins[index], LOW);
  }
  delay(250);
}
`,
    },
  ];
}

function buildHeartbeat(def: PartDefinition): Draft[] {
  const parts = [part('hb1', def.type, ...Object.values(place(0)) as [number, number], { bpm: 72 })];
  const links = [
    L(BOARD, '5V', 'hb1', 'VCC'),
    L(BOARD, 'GND.1', 'hb1', 'GND'),
    L('hb1', 'OUT', BOARD, '2'),
  ];
  return [
    {
      name: 'Count the heartbeat',
      description: 'Every beat of the pulse sensor is counted and printed.',
      level: 'everyday',
      tags: ['heartbeat', 'pulse'],
      parts,
      links,
      sketch: `const int pulsePin = 2;
int beats = 0;
bool lastState = LOW;

void setup() {
  pinMode(pulsePin, INPUT);
  Serial.begin(9600);
  Serial.println("Waiting for a pulse");
}

void loop() {
  bool state = digitalRead(pulsePin);
  if (state == HIGH && lastState == LOW) {
    beats++;
    Serial.print("beat ");
    Serial.println(beats);
  }
  lastState = state;
}
`,
    },
    {
      name: 'Heartbeat flashes the lamp',
      description: 'The lamp on pin 9 lights up with every beat.',
      level: 'everyday',
      tags: ['heartbeat', 'led'],
      parts: [
        ...parts,
        part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
        part('led1', 'wokwi-led', ...Object.values(place(2)) as [number, number], { color: 'red' }),
      ],
      links: [
        ...links,
        L(BOARD, '9', 'r1', '1'),
        L('r1', '2', 'led1', 'A'),
        L('led1', 'C', BOARD, 'GND.2'),
      ],
      sketch: `const int pulsePin = 2;
const int ledPin = 9;

void setup() {
  pinMode(pulsePin, INPUT);
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool beat = digitalRead(pulsePin) == HIGH;
  digitalWrite(ledPin, beat ? HIGH : LOW);
  delay(20);
}
`,
    },
  ];
}

function buildUltrasonic(def: PartDefinition): Draft[] {
  const parts = [part('sonar1', def.type, ...Object.values(place(0)) as [number, number], { distance: 30 })];
  const links = [
    L(BOARD, '5V', 'sonar1', 'VCC'),
    L(BOARD, 'GND.1', 'sonar1', 'GND'),
    L(BOARD, '9', 'sonar1', 'TRIG'),
    L(BOARD, '10', 'sonar1', 'ECHO'),
  ];
  return [
    {
      name: 'Ultrasonic ruler',
      description: 'The trigger pulse and the echo are measured with pulseIn.',
      level: 'starter',
      tags: ['ultrasonic', 'distance'],
      parts,
      links,
      sketch: `const int trigPin = 9;
const int echoPin = 10;

void setup() {
  pinMode(trigPin, OUTPUT);
  pinMode(echoPin, INPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  unsigned long duration = pulseIn(echoPin, HIGH, 30000);
  long cm = duration / 58;
  Serial.print("distance=");
  Serial.print(cm);
  Serial.println("cm");
  delay(450);
}
`,
    },
    {
      name: 'Ultrasonic proximity alarm',
      description: 'Anything closer than 30 cm lights the lamp and sounds the buzzer.',
      level: 'everyday',
      tags: ['ultrasonic', 'alarm'],
      parts: [
        ...parts,
        part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
        part('led1', 'wokwi-led', ...Object.values(place(2)) as [number, number], { color: 'red' }),
        part('buz1', 'wokwi-buzzer', ...Object.values(place(3)) as [number, number]),
      ],
      links: [
        ...links,
        L(BOARD, '8', 'r1', '1'),
        L('r1', '2', 'led1', 'A'),
        L('led1', 'C', BOARD, 'GND.2'),
        L(BOARD, '7', 'buz1', '1'),
        L('buz1', '2', BOARD, 'GND.3'),
      ],
      sketch: `const int trigPin = 9;
const int echoPin = 10;
const int ledPin = 8;
const int tonePin = 7;

void setup() {
  pinMode(trigPin, OUTPUT);
  pinMode(echoPin, INPUT);
  pinMode(ledPin, OUTPUT);
  pinMode(tonePin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  long cm = pulseIn(echoPin, HIGH, 30000) / 58;
  bool close = cm > 0 && cm < 30;
  digitalWrite(ledPin, close ? HIGH : LOW);
  if (close) {
    tone(tonePin, 880, 120);
  }
  Serial.print("distance=");
  Serial.println(cm);
  delay(400);
}
`,
    },
  ];
}

function buildDht(def: PartDefinition): Draft[] {
  const parts = [part('dht1', def.type, ...Object.values(place(0)) as [number, number], { temperature: 24, humidity: 55 })];
  const links = [
    L(BOARD, '5V', 'dht1', 'VCC'),
    L(BOARD, 'GND.1', 'dht1', 'GND'),
    L(BOARD, '2', 'dht1', 'SDA'),
  ];
  return [
    {
      name: 'Climate readout',
      description: 'The DHT library reads temperature and humidity.',
      level: 'starter',
      tags: ['dht', 'temperature', 'humidity'],
      parts,
      links,
      sketch: `#include <DHT.h>

DHT sensor(2, DHT22);

void setup() {
  Serial.begin(9600);
  sensor.begin();
}

void loop() {
  float humidity = sensor.readHumidity();
  float temperature = sensor.readTemperature();
  if (isnan(humidity) || isnan(temperature)) {
    Serial.println("DHT read failed");
  } else {
    Serial.print("temperature=");
    Serial.print(temperature);
    Serial.print("C humidity=");
    Serial.print(humidity);
    Serial.println("%");
  }
  delay(2200);
}
`,
    },
    {
      name: 'Climate on the LCD',
      description: 'Temperature and humidity are shown on a 16x2 display.',
      level: 'advanced',
      tags: ['dht', 'lcd'],
      parts: [
        ...parts,
        part('lcd1', 'wokwi-lcd1602', ...Object.values(place(1)) as [number, number], { backlight: true }),
      ],
      links: [
        ...links,
        L(BOARD, '5V', 'lcd1', 'VDD'),
        L(BOARD, 'GND.2', 'lcd1', 'VSS'),
        L(BOARD, 'GND.3', 'lcd1', 'V0'),
        L(BOARD, 'GND.1', 'lcd1', 'RW'),
        L(BOARD, '12', 'lcd1', 'RS'),
        L(BOARD, '11', 'lcd1', 'E'),
        L(BOARD, '5', 'lcd1', 'D4'),
        L(BOARD, '4', 'lcd1', 'D5'),
        L(BOARD, '3', 'lcd1', 'D6'),
        L(BOARD, '2', 'lcd1', 'D7'),
        L(BOARD, '5V', 'lcd1', 'A'),
        L(BOARD, 'GND.1', 'lcd1', 'K'),
      ],
      sketch: `#include <DHT.h>
#include <LiquidCrystal.h>

DHT sensor(2, DHT22);
LiquidCrystal lcd(12, 11, 5, 4, 3, 2);

void setup() {
  Serial.begin(9600);
  sensor.begin();
  lcd.begin(16, 2);
  lcd.print("Climate");
}

void loop() {
  float humidity = sensor.readHumidity();
  float temperature = sensor.readTemperature();
  lcd.setCursor(0, 1);
  if (isnan(temperature)) {
    lcd.print("sensor error");
  } else {
    lcd.print(temperature, 1);
    lcd.print("C ");
    lcd.print(humidity, 0);
    lcd.print("%");
  }
  delay(2000);
}
`,
    },
  ];
}

function buildNeopixel(def: PartDefinition): Draft[] {
  const pixels = def.sim.kind === 'neopixel' ? def.sim.pixels : 1;
  const parts = [part('np1', def.type, ...Object.values(place(0)) as [number, number], { pixels })];
  const links = [
    L(BOARD, '5V', 'np1', def.type === 'wokwi-neopixel' ? 'VDD' : 'VCC'),
    L(BOARD, 'GND.1', 'np1', def.type === 'wokwi-neopixel' ? 'VSS' : 'GND'),
    L(BOARD, '6', 'np1', 'DIN'),
  ];
  return [
    {
      name: 'NeoPixel colour',
      description: `The Adafruit NeoPixel library drives ${pixels} addressable LED${pixels === 1 ? '' : 's'} on pin 6.`,
      level: 'everyday',
      tags: ['neopixel', 'rgb'],
      parts,
      links,
      sketch: `#include <Adafruit_NeoPixel.h>

Adafruit_NeoPixel strip(${pixels}, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  strip.begin();
  Serial.begin(9600);
  Serial.println("NeoPixel ready");
}

void loop() {
  strip.setPixelColor(0, 255, 40, 0);
  strip.show();
  delay(700);
  strip.setPixelColor(0, 0, 40, 255);
  strip.show();
  delay(700);
}
`,
    },
    {
      name: 'NeoPixel chase',
      description: 'One colour walks through the strip.',
      level: 'everyday',
      tags: ['neopixel', 'chase'],
      parts,
      links,
      sketch: `#include <Adafruit_NeoPixel.h>

Adafruit_NeoPixel strip(${pixels}, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  strip.begin();
  Serial.begin(9600);
}

void loop() {
  for (int index = 0; index < ${pixels}; index++) {
    strip.clear();
    strip.setPixelColor(index, 0, 180, 255);
    strip.show();
    delay(120);
  }
}
`,
    },
  ];
}

function buildMotor(def: PartDefinition): Draft[] {
  const parts = [part('motor1', def.type, ...Object.values(place(0)) as [number, number])];
  const links = [L(BOARD, '9', 'motor1', '1'), L('motor1', '2', BOARD, 'GND.1')];
  return [
    {
      name: 'Motor run and stop',
      description: 'The load runs for two seconds and then rests.',
      level: 'starter',
      tags: ['motor', 'output'],
      parts,
      links,
      sketch: `const int motorPin = 9;

void setup() {
  pinMode(motorPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(motorPin, HIGH);
  Serial.println("running");
  delay(2000);
  digitalWrite(motorPin, LOW);
  Serial.println("stopped");
  delay(2000);
}
`,
    },
    {
      name: 'Motor speed control',
      description: 'PWM on pin 9 sets the speed of the load.',
      level: 'everyday',
      tags: ['motor', 'pwm'],
      parts,
      links,
      sketch: `const int motorPin = 9;

void setup() {
  pinMode(motorPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  for (int speed = 0; speed <= 255; speed += 15) {
    analogWrite(motorPin, speed);
    Serial.print("speed=");
    Serial.println(speed);
    delay(150);
  }
}
`,
    },
  ];
}

function buildAnalogSensor(def: PartDefinition): Draft[] {
  const outPin = def.sim.kind === 'analog-sensor' ? def.sim.outPin : 'OUT';
  const digitalPin = def.sim.kind === 'analog-sensor' ? def.sim.digitalPin : undefined;
  const inverted = def.sim.kind === 'analog-sensor' && Boolean(def.sim.invertDigital);
  const parts = [part('sensor1', def.type, ...Object.values(place(0)) as [number, number])];
  const links = [
    L(BOARD, '5V', 'sensor1', 'VCC'),
    L(BOARD, 'GND.1', 'sensor1', 'GND'),
    L('sensor1', outPin, BOARD, 'A0'),
  ];
  if (digitalPin) links.push(L('sensor1', digitalPin, BOARD, '2'));
  const drafts: Draft[] = [
    {
      name: `${def.label} analogue reading`,
      description: `The analogue output of the ${def.label.toLowerCase()} is read on A0.`,
      level: 'everyday',
      tags: ['sensor', 'analogue'],
      parts,
      links,
      sketch: `const int sensorPin = A0;

void setup() {
  Serial.begin(9600);
  Serial.println("${cstr(def.label)} ready");
}

void loop() {
  int raw = analogRead(sensorPin);
  int percent = map(raw, 0, 1023, 0, 100);
  Serial.print("raw=");
  Serial.print(raw);
  Serial.print(" level=");
  Serial.println(percent);
  delay(400);
}
`,
    },
  ];
  if (digitalPin) {
    drafts.push({
      name: `${def.label} digital trip`,
      description: inverted
        ? `The digital output of the ${def.label.toLowerCase()} pulls low when it trips.`
        : `The digital output of the ${def.label.toLowerCase()} goes high when it trips.`,
      level: 'everyday',
      tags: ['sensor', 'digital'],
      parts,
      links,
      sketch: inverted
        ? `const int tripPin = 2;

void setup() {
  pinMode(tripPin, INPUT);
  Serial.begin(9600);
}

void loop() {
  bool tripped = digitalRead(tripPin) == LOW;
  Serial.println(tripped ? "tripped" : "idle");
  delay(300);
}
`
        : `const int tripPin = 2;

void setup() {
  pinMode(tripPin, INPUT);
  Serial.begin(9600);
}

void loop() {
  bool tripped = digitalRead(tripPin) == HIGH;
  Serial.println(tripped ? "tripped" : "idle");
  delay(300);
}
`,
    });
  } else {
    drafts.push({
      name: `${def.label} threshold alarm`,
      description: 'The lamp comes on when the reading passes 60 percent.',
      level: 'everyday',
      tags: ['sensor', 'threshold'],
      parts: [
        ...parts,
        part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
        part('led1', 'wokwi-led', ...Object.values(place(2)) as [number, number], { color: 'red' }),
      ],
      links: [
        ...links,
        L(BOARD, '9', 'r1', '1'),
        L('r1', '2', 'led1', 'A'),
        L('led1', 'C', BOARD, 'GND.2'),
      ],
      sketch: `const int sensorPin = A0;
const int ledPin = 9;

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int percent = map(analogRead(sensorPin), 0, 1023, 0, 100);
  digitalWrite(ledPin, percent > 60 ? HIGH : LOW);
  Serial.print("level=");
  Serial.println(percent);
  delay(300);
}
`,
    });
  }
  return drafts;
}

function buildDigitalSensor(def: PartDefinition): Draft[] {
  const activeHigh = def.sim.kind === 'digital-sensor' ? def.sim.activeHigh : true;
  const parts = [part('sensor1', def.type, ...Object.values(place(0)) as [number, number])];
  const links = [
    L(BOARD, '5V', 'sensor1', 'VCC'),
    L(BOARD, 'GND.1', 'sensor1', 'GND'),
    L('sensor1', 'OUT', BOARD, '2'),
  ];
  return [
    {
      name: `${def.label} output`,
      description: activeHigh
        ? `The output of the ${def.label.toLowerCase()} goes high while it is triggered.`
        : `The output of the ${def.label.toLowerCase()} pulls low while it is triggered.`,
      level: 'everyday',
      tags: ['sensor', 'digital'],
      parts,
      links,
      sketch: activeHigh
        ? `const int sensorPin = 2;

void setup() {
  pinMode(sensorPin, INPUT);
  Serial.begin(9600);
}

void loop() {
  bool active = digitalRead(sensorPin) == HIGH;
  Serial.println(active ? "TRIGGERED" : "idle");
  delay(300);
}
`
        : `const int sensorPin = 2;

void setup() {
  pinMode(sensorPin, INPUT);
  Serial.begin(9600);
}

void loop() {
  bool active = digitalRead(sensorPin) == LOW;
  Serial.println(active ? "BLOCKED" : "clear");
  delay(300);
}
`,
    },
    {
      name: `${def.label} drives the lamp`,
      description: 'The lamp on pin 9 follows the state of the sensor.',
      level: 'everyday',
      tags: ['sensor', 'led'],
      parts: [
        ...parts,
        part('r1', 'wokwi-resistor', ...Object.values(place(1)) as [number, number], { value: '220' }),
        part('led1', 'wokwi-led', ...Object.values(place(2)) as [number, number], { color: 'yellow' }),
      ],
      links: [
        ...links,
        L(BOARD, '9', 'r1', '1'),
        L('r1', '2', 'led1', 'A'),
        L('led1', 'C', BOARD, 'GND.2'),
      ],
      sketch: `const int sensorPin = 2;
const int ledPin = 9;

void setup() {
  pinMode(sensorPin, INPUT);
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool active = digitalRead(sensorPin) ${activeHigh ? '== HIGH' : '== LOW'};
  digitalWrite(ledPin, active ? HIGH : LOW);
  delay(100);
}
`,
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Visual modules: real code, honest about the missing device model   */
/* ------------------------------------------------------------------ */

function buildVisual(def: PartDefinition): Draft[] {
  const parts = [part('mod1', def.type, ...Object.values(place(0)) as [number, number])];
  // Only wire pins the catalogue declares: the project schema validates
  // every endpoint against `def.pins`, and so does the bench itself.
  const power = ['VCC', 'VDD', 'VIN', '5V', '3V3', '+'].find((pin) => def.pins.includes(pin));
  const ground = ['GND', 'VSS', '-', 'GND.1'].find((pin) => def.pins.includes(pin));
  const boardPower = power === '3V3' ? '3.3V' : '5V';
  const supplyLinks = (): Link[] => {
    const links: Link[] = [];
    if (power) links.push(L(BOARD, boardPower, 'mod1', power));
    if (ground) links.push(L(BOARD, 'GND.1', 'mod1', ground));
    return links;
  };
  const mosi = ['MOSI', 'DI', 'COPI'].find((pin) => def.pins.includes(pin));
  const miso = ['MISO', 'DO', 'CIPO'].find((pin) => def.pins.includes(pin));
  const chipSelect = ['CS', 'SS', 'CE'].find((pin) => def.pins.includes(pin));

  if (def.pins.includes('SDA') && def.pins.includes('SCL')) {
    const links = [
      ...supplyLinks(),
      L(BOARD, 'A4', 'mod1', 'SDA'),
      L(BOARD, 'A5', 'mod1', 'SCL'),
    ];
    return [
      {
        name: `${def.label} on the I2C bus`,
        description: `A bus scan for the ${def.label.toLowerCase()}. The module is a visual model, so nothing answers yet.`,
        level: 'advanced',
        tags: ['i2c', 'bus'],
        parts,
        links,
        sketch: i2cScan(),
      },
      {
        name: `${def.label} register read`,
        description: `Reads one register of the ${def.label.toLowerCase()} over I2C.`,
        level: 'advanced',
        tags: ['i2c', 'register'],
        parts,
        links,
        sketch: i2cRegister('0x29', '0x00', def.label),
      },
    ];
  }

  if (def.pins.includes('SCK') && mosi && miso) {
    const links = [
      ...supplyLinks(),
      L(BOARD, '13', 'mod1', 'SCK'),
      L(BOARD, '11', 'mod1', mosi),
      L(BOARD, '12', 'mod1', miso),
      ...(chipSelect ? [L(BOARD, '10', 'mod1', chipSelect)] : []),
    ];
    return [
      {
        name: `${def.label} on the SPI bus`,
        description: `A status register read from the ${def.label.toLowerCase()}. The module is a visual model.`,
        level: 'advanced',
        tags: ['spi', 'bus'],
        parts,
        links,
        sketch: spiTransfer('0x9F', def.label),
      },
      {
        name: `${def.label} reset pulse`,
        description: `The chip select line of the ${def.label.toLowerCase()} is pulsed between two transfers.`,
        level: 'advanced',
        tags: ['spi', 'chip select'],
        parts,
        links,
        sketch: `#include <SPI.h>

const uint8_t chipSelect = 10;

void setup() {
  Serial.begin(9600);
  pinMode(chipSelect, OUTPUT);
  SPI.begin();
  Serial.println("${cstr(def.label)} ready");
}

void loop() {
  digitalWrite(chipSelect, LOW);
  delayMicroseconds(10);
  digitalWrite(chipSelect, HIGH);
  Serial.println("chip selected");
  delay(1000);
}
`,
      },
    ];
  }

  if (def.pins.includes('TX') && def.pins.includes('RX')) {
    const links = [
      ...supplyLinks(),
      L(BOARD, '8', 'mod1', 'RX'),
      L(BOARD, '9', 'mod1', 'TX'),
    ];
    return [
      {
        name: `${def.label} over the serial link`,
        description: `An AT command is sent to the ${def.label.toLowerCase()} and the answer is printed.`,
        level: 'advanced',
        tags: ['serial', 'uart'],
        parts,
        links,
        sketch: serialAt('AT', def.label),
      },
      {
        name: `${def.label} keeps its settings`,
        description: `The ${def.label.toLowerCase()} is asked for its version.`,
        level: 'advanced',
        tags: ['serial', 'uart'],
        parts,
        links,
        sketch: serialAt('AT+VERSION', def.label),
      },
    ];
  }

  if (def.pins.includes('DATA')) {
    const links = [
      ...supplyLinks(),
      L(BOARD, '2', 'mod1', 'DATA'),
    ];
    return [
      {
        name: `${def.label} host timing`,
        description: `The one-wire line of the ${def.label.toLowerCase()} is pulled low and released by hand.`,
        level: 'advanced',
        tags: ['one-wire', 'timing'],
        parts,
        links,
        sketch: `const int dataPin = 2;

void setup() {
  pinMode(dataPin, OUTPUT);
  Serial.begin(9600);
  Serial.println("${cstr(def.label)} ready");
}

void loop() {
  digitalWrite(dataPin, LOW);
  delay(20);
  digitalWrite(dataPin, HIGH);
  delay(20);
  Serial.println("line released");
  delay(480);
}
`,
      },
      {
        name: `${def.label} listen window`,
        description: `The sketch watches the one-wire line of the ${def.label.toLowerCase()}.`,
        level: 'advanced',
        tags: ['one-wire', 'listen'],
        parts,
        links,
        sketch: `const int dataPin = 2;

void setup() {
  pinMode(dataPin, INPUT);
  Serial.begin(9600);
  Serial.println("listening");
}

void loop() {
  bool level = digitalRead(dataPin);
  Serial.print("line=");
  Serial.println(level ? "HIGH" : "LOW");
  delay(250);
}
`,
      },
    ];
  }

  // Everything else: a plain digital module with a supply and an output.
  const outputPin = def.pins.find((pin) => /^(OUT|OUT\d|CLK|DIO|DAT|SW|AD0|INT|CLK|DT)$/.test(pin));
  const links = supplyLinks();
  if (outputPin) links.push(L('mod1', outputPin, BOARD, '2'));
  const readsOutput = Boolean(outputPin);
  return [
    {
      name: `${def.label} wiring`,
      description: `The ${def.label.toLowerCase()} is powered and its output is watched on pin 2.`,
      level: 'advanced',
      tags: ['module', 'wiring'],
      parts,
      links,
      sketch: readsOutput
        ? `const int signalPin = 2;

void setup() {
  pinMode(signalPin, INPUT);
  Serial.begin(9600);
  Serial.println("${cstr(def.label)} ready");
}

void loop() {
  Serial.print("output=");
  Serial.println(digitalRead(signalPin) ? "HIGH" : "LOW");
  delay(400);
}
`
        : `void setup() {
  Serial.begin(9600);
  Serial.println("${cstr(def.label)} ready");
}

void loop() {
  Serial.println("${cstr(def.label)} is powered");
  delay(1000);
}
`,
    },
    {
      name: `${def.label} heartbeat check`,
      description: `A second look at the ${def.label.toLowerCase()} every second, with the state on the serial monitor.`,
      level: 'advanced',
      tags: ['module', 'status'],
      parts,
      links,
      sketch: readsOutput
        ? `const int signalPin = 2;

void setup() {
  pinMode(signalPin, INPUT);
  Serial.begin(9600);
}

void loop() {
  Serial.print("[${cstr(def.label)}] ");
  Serial.println(digitalRead(signalPin) ? "active" : "idle");
  delay(1000);
}
`
        : `void setup() {
  Serial.begin(9600);
}

void loop() {
  Serial.println("[${cstr(def.label)}] alive");
  delay(1000);
}
`,
    },
  ];
}

function buildBoard(): Draft[] {
  return [
    {
      name: 'Hello world',
      description: 'The smallest sketch that prints a line and blinks the lamp.',
      level: 'starter',
      tags: ['uno', 'hello world'],
      parts: [
        part('r1', 'wokwi-resistor', ...Object.values(place(0)) as [number, number], { value: '220' }),
        part('led1', 'wokwi-led', ...Object.values(place(1)) as [number, number], { color: 'red' }),
      ],
      links: [
        L(BOARD, '13', 'r1', '1'),
        L('r1', '2', 'led1', 'A'),
        L('led1', 'C', BOARD, 'GND.1'),
      ],
      sketch: `void setup() {
  pinMode(13, OUTPUT);
  Serial.begin(9600);
  Serial.println("Hello from IOTSim");
}

void loop() {
  digitalWrite(13, HIGH);
  delay(500);
  digitalWrite(13, LOW);
  delay(500);
}
`,
    },
    {
      name: 'Pin map tour',
      description: 'Prints what the Uno sees on a floating input pin.',
      level: 'starter',
      tags: ['uno', 'pins'],
      parts: [],
      links: [],
      sketch: serialEcho(2),
    },
  ];
}

function buildFor(def: PartDefinition): Draft[] {
  switch (def.sim.kind) {
    case 'led':
      return buildLed(def);
    case 'rgb-led':
      return buildRgbLed(def);
    case 'resistor':
      return buildResistor(def);
    case 'button':
      return buildButton(def);
    case 'switch':
      return buildSwitch(def);
    case 'dip8':
      return buildDip(def);
    case 'pot':
      return buildPot(def);
    case 'joystick':
      return buildJoystick(def);
    case 'keypad':
      return buildKeypad(def);
    case 'buzzer':
      return buildBuzzer(def);
    case 'servo':
      return buildServo(def);
    case 'relay':
      return buildRelay(def);
    case 'bar':
      return buildBar(def);
    case 'sevenseg':
      return buildSevenSeg(def);
    case 'lcd':
      return buildLcd(def);
    case 'ssd1306':
      return buildOled(def);
    case 'traffic':
      return buildTraffic(def);
    case 'heartbeat':
      return buildHeartbeat(def);
    case 'hc-sr04':
      return buildUltrasonic(def);
    case 'dht22':
      return buildDht(def);
    case 'neopixel':
      return buildNeopixel(def);
    case 'motor':
      return buildMotor(def);
    case 'analog-sensor':
      return buildAnalogSensor(def);
    case 'digital-sensor':
      return buildDigitalSensor(def);
    default:
      if (def.type === 'arduino-uno') return buildBoard();
      return buildVisual(def);
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function buildSamples(): Sample[] {
  const samples: Sample[] = [];
  for (const definition of Object.values(PART_DEFS)) {
    const drafts = buildFor(definition);
    for (const draft of drafts) {
      samples.push({
        id: `${definition.type}:${slugify(draft.name)}`,
        name: draft.name,
        description: draft.description,
        partType: definition.type,
        partLabel: definition.label,
        category: definition.category,
        fidelity: definition.fidelity,
        level: draft.level,
        tags: draft.tags,
        create: () => buildProject(draft),
      });
    }
  }
  return samples;
}

/** Every sample project in the catalogue. */
export const SAMPLES: Sample[] = buildSamples();

/** Samples that are built around a given part type. */
export function samplesForPart(partType: string): Sample[] {
  return SAMPLES.filter((sample) => sample.partType === partType);
}
