import type { PartInstance, Project, PropertyValue, Wire } from './types';

const BLINK_SKETCH = `void setup() {
  pinMode(13, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(13, HIGH);
  Serial.println("on");
  delay(500);
  digitalWrite(13, LOW);
  Serial.println("off");
  delay(500);
}
`;

const BUTTON_SKETCH = `const int ledPin = 13;
const int buttonPin = 2;

void setup() {
  pinMode(ledPin, OUTPUT);
  pinMode(buttonPin, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  bool pressed = digitalRead(buttonPin) == LOW;
  digitalWrite(ledPin, pressed ? HIGH : LOW);
  Serial.println(pressed ? "pressed" : "released");
  delay(250);
}
`;

const POT_SKETCH = `const int knobPin = A0;
const int ledPin = 9;

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int knob = analogRead(knobPin);
  int level = map(knob, 0, 1023, 0, 255);
  analogWrite(ledPin, level);
  Serial.print("knob=");
  Serial.print(knob);
  Serial.print(" pwm=");
  Serial.println(level);
  delay(120);
}
`;

const SERVO_SKETCH = `#include <Servo.h>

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
`;

const ULTRASONIC_SKETCH = `const int trigPin = 9;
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
`;

const LCD_SKETCH = `// Drive an HD44780 LCD directly in 4-bit mode.
const int rs = 12, en = 11;
const int d4 = 5, d5 = 4, d6 = 3, d7 = 2;

void pulseEnable() {
  digitalWrite(en, HIGH);
  delayMicroseconds(2);
  digitalWrite(en, LOW);
  delayMicroseconds(60);
}

void writeNibble(byte value) {
  digitalWrite(d4, value & 1);
  digitalWrite(d5, (value >> 1) & 1);
  digitalWrite(d6, (value >> 2) & 1);
  digitalWrite(d7, (value >> 3) & 1);
  pulseEnable();
}

void sendByte(byte value, bool isData) {
  digitalWrite(rs, isData ? HIGH : LOW);
  writeNibble(value >> 4);
  writeNibble(value & 0x0f);
  delayMicroseconds(60);
}

void printText(const char *text) {
  while (*text) sendByte(*text++, true);
}

void setup() {
  pinMode(rs, OUTPUT);
  pinMode(en, OUTPUT);
  pinMode(d4, OUTPUT);
  pinMode(d5, OUTPUT);
  pinMode(d6, OUTPUT);
  pinMode(d7, OUTPUT);
  Serial.begin(9600);

  delay(60);
  writeNibble(0x03);
  delay(5);
  writeNibble(0x03);
  delay(1);
  writeNibble(0x03);
  writeNibble(0x02);
  sendByte(0x28, false);
  sendByte(0x0c, false);
  sendByte(0x01, false);
  delay(2);
  sendByte(0x06, false);

  sendByte(0x80, false);
  printText("IOTSim bench");
  sendByte(0xc0, false);
  printText("LCD is live");
  Serial.println("LCD ready");
}

void loop() {
  delay(1000);
}
`;

const KEYPAD_SKETCH = `const byte rowPins[4] = {9, 8, 7, 6};
const byte colPins[4] = {5, 4, 3, 2};
const char keys[4][4] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};

void setup() {
  for (byte r = 0; r < 4; r++) {
    pinMode(rowPins[r], OUTPUT);
    digitalWrite(rowPins[r], HIGH);
  }
  for (byte c = 0; c < 4; c++) {
    pinMode(colPins[c], INPUT_PULLUP);
  }
  Serial.begin(9600);
  Serial.println("Keypad ready");
}

void loop() {
  for (byte r = 0; r < 4; r++) {
    digitalWrite(rowPins[r], LOW);
    for (byte c = 0; c < 4; c++) {
      if (digitalRead(colPins[c]) == LOW) {
        Serial.print("key=");
        Serial.println(keys[r][c]);
        while (digitalRead(colPins[c]) == LOW) delay(10);
        delay(30);
      }
    }
    digitalWrite(rowPins[r], HIGH);
  }
  delay(8);
}
`;

const DHT_SKETCH = `#include <DHT.h>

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
`;

function wire(
  id: string,
  fromPart: string,
  fromPin: string,
  toPart: string,
  toPin: string,
  color: string,
): Wire {
  return {
    id,
    from: { part: fromPart, pin: fromPin },
    to: { part: toPart, pin: toPin },
    color,
  };
}

function part(
  id: string,
  type: string,
  x: number,
  y: number,
  properties: Record<string, PropertyValue> = {},
): PartInstance {
  return { id, type, x, y, rotation: 0, properties };
}

const RED = '#c7472f';
const BLACK = '#2b2b28';
const GREEN = '#3c7a57';
const YELLOW = '#d7a33d';
const BLUE = '#4b6f9e';

export function blinkExample(): Project {
  return {
    schemaVersion: 1,
    name: 'Blink',
    board: { id: 'uno1', type: 'arduino-uno', x: 50, y: 70, rotation: 0 },
    parts: [
      part('r1', 'wokwi-resistor', 360, 240, { value: '220' }),
      part('led1', 'wokwi-led', 460, 230, { color: 'red' }),
    ],
    wires: [
      wire('w1', 'uno1', '13', 'r1', '1', GREEN),
      wire('w2', 'r1', '2', 'led1', 'A', GREEN),
      wire('w3', 'led1', 'C', 'uno1', 'GND.2', BLACK),
    ],
    sketch: BLINK_SKETCH,
  };
}

export function buttonExample(): Project {
  return {
    schemaVersion: 1,
    name: 'Button + LED',
    board: { id: 'uno1', type: 'arduino-uno', x: 50, y: 70, rotation: 0 },
    parts: [
      part('btn1', 'wokwi-pushbutton', 370, 260, { label: 'PRESS' }),
      part('r1', 'wokwi-resistor', 360, 120, { value: '220' }),
      part('led1', 'wokwi-led', 460, 110, { color: 'green' }),
    ],
    wires: [
      wire('w1', 'uno1', '2', 'btn1', '1.l', GREEN),
      wire('w2', 'btn1', '2.r', 'uno1', 'GND.1', BLACK),
      wire('w3', 'uno1', '13', 'r1', '1', GREEN),
      wire('w4', 'r1', '2', 'led1', 'A', GREEN),
      wire('w5', 'led1', 'C', 'uno1', 'GND.2', BLACK),
    ],
    sketch: BUTTON_SKETCH,
  };
}

export function potentiometerExample(): Project {
  return {
    schemaVersion: 1,
    name: 'Knob dimmer',
    board: { id: 'uno1', type: 'arduino-uno', x: 50, y: 70, rotation: 0 },
    parts: [
      part('pot1', 'wokwi-potentiometer', 370, 110, { value: 512 }),
      part('r1', 'wokwi-resistor', 500, 250, { value: '220' }),
      part('led1', 'wokwi-led', 560, 240, { color: 'orange' }),
    ],
    wires: [
      wire('w1', 'uno1', '5V', 'pot1', 'VCC', RED),
      wire('w2', 'uno1', 'GND.1', 'pot1', 'GND', BLACK),
      wire('w3', 'pot1', 'SIG', 'uno1', 'A0', YELLOW),
      wire('w4', 'uno1', '9', 'r1', '1', GREEN),
      wire('w5', 'r1', '2', 'led1', 'A', GREEN),
      wire('w6', 'led1', 'C', 'uno1', 'GND.2', BLACK),
    ],
    sketch: POT_SKETCH,
  };
}

export function servoExample(): Project {
  return {
    schemaVersion: 1,
    name: 'Servo sweep',
    board: { id: 'uno1', type: 'arduino-uno', x: 50, y: 70, rotation: 0 },
    parts: [part('servo1', 'wokwi-servo', 380, 120, { horn: 'single' })],
    wires: [
      wire('w1', 'uno1', '5V', 'servo1', 'V+', RED),
      wire('w2', 'uno1', 'GND.1', 'servo1', 'GND', BLACK),
      wire('w3', 'uno1', '9', 'servo1', 'PWM', YELLOW),
    ],
    sketch: SERVO_SKETCH,
  };
}

export function ultrasonicExample(): Project {
  return {
    schemaVersion: 1,
    name: 'Ultrasonic ruler',
    board: { id: 'uno1', type: 'arduino-uno', x: 50, y: 70, rotation: 0 },
    parts: [part('sonar1', 'wokwi-hc-sr04', 380, 110, { distance: 30 })],
    wires: [
      wire('w1', 'uno1', '5V', 'sonar1', 'VCC', RED),
      wire('w2', 'uno1', 'GND.1', 'sonar1', 'GND', BLACK),
      wire('w3', 'uno1', '9', 'sonar1', 'TRIG', GREEN),
      wire('w4', 'uno1', '10', 'sonar1', 'ECHO', BLUE),
    ],
    sketch: ULTRASONIC_SKETCH,
  };
}

export function lcdExample(): Project {
  return {
    schemaVersion: 1,
    name: 'LCD welcome',
    board: { id: 'uno1', type: 'arduino-uno', x: 40, y: 60, rotation: 0 },
    parts: [part('lcd1', 'wokwi-lcd1602', 380, 80, { backlight: true })],
    wires: [
      wire('w1', 'uno1', '5V', 'lcd1', 'VDD', RED),
      wire('w2', 'uno1', 'GND.1', 'lcd1', 'VSS', BLACK),
      wire('w3', 'uno1', 'GND.2', 'lcd1', 'V0', BLACK),
      wire('w4', 'uno1', 'GND.3', 'lcd1', 'RW', BLACK),
      wire('w5', 'uno1', '12', 'lcd1', 'RS', GREEN),
      wire('w6', 'uno1', '11', 'lcd1', 'E', GREEN),
      wire('w7', 'uno1', '5', 'lcd1', 'D4', YELLOW),
      wire('w8', 'uno1', '4', 'lcd1', 'D5', YELLOW),
      wire('w9', 'uno1', '3', 'lcd1', 'D6', YELLOW),
      wire('w10', 'uno1', '2', 'lcd1', 'D7', YELLOW),
      wire('w11', 'uno1', '5V', 'lcd1', 'A', RED),
      wire('w12', 'uno1', 'GND.1', 'lcd1', 'K', BLACK),
    ],
    sketch: LCD_SKETCH,
  };
}

export function keypadExample(): Project {
  return {
    schemaVersion: 1,
    name: 'Keypad reader',
    board: { id: 'uno1', type: 'arduino-uno', x: 40, y: 60, rotation: 0 },
    parts: [part('keypad1', 'wokwi-membrane-keypad', 390, 80)],
    wires: [
      wire('w1', 'uno1', '9', 'keypad1', 'R1', GREEN),
      wire('w2', 'uno1', '8', 'keypad1', 'R2', GREEN),
      wire('w3', 'uno1', '7', 'keypad1', 'R3', GREEN),
      wire('w4', 'uno1', '6', 'keypad1', 'R4', GREEN),
      wire('w5', 'uno1', '5', 'keypad1', 'C1', YELLOW),
      wire('w6', 'uno1', '4', 'keypad1', 'C2', YELLOW),
      wire('w7', 'uno1', '3', 'keypad1', 'C3', YELLOW),
      wire('w8', 'uno1', '2', 'keypad1', 'C4', YELLOW),
    ],
    sketch: KEYPAD_SKETCH,
  };
}

export function dhtExample(): Project {
  return {
    schemaVersion: 1,
    name: 'DHT22 climate',
    board: { id: 'uno1', type: 'arduino-uno', x: 50, y: 70, rotation: 0 },
    parts: [
      part('dht1', 'wokwi-dht22', 390, 110, { temperature: 24.5, humidity: 56 }),
    ],
    wires: [
      wire('w1', 'uno1', '5V', 'dht1', 'VCC', RED),
      wire('w2', 'uno1', 'GND.1', 'dht1', 'GND', BLACK),
      wire('w3', 'uno1', '2', 'dht1', 'SDA', BLUE),
    ],
    sketch: DHT_SKETCH,
  };
}

export interface ExampleDefinition {
  id: string;
  name: string;
  description: string;
  create: () => Project;
}

export const EXAMPLES: ExampleDefinition[] = [
  {
    id: 'blink',
    name: 'Blink',
    description: 'Uno, resistor and LED on pin 13 with serial output.',
    create: blinkExample,
  },
  {
    id: 'button',
    name: 'Button + LED',
    description: 'A pull-up pushbutton on pin 2 drives the LED on pin 13.',
    create: buttonExample,
  },
  {
    id: 'pot',
    name: 'Knob dimmer',
    description: 'A potentiometer on A0 sets PWM brightness on pin 9.',
    create: potentiometerExample,
  },
  {
    id: 'servo',
    name: 'Servo sweep',
    description: 'The Servo library sweeps a horn through 180 degrees.',
    create: servoExample,
  },
  {
    id: 'ultrasonic',
    name: 'Ultrasonic ruler',
    description: 'HC-SR04 trigger and echo measured with pulseIn.',
    create: ultrasonicExample,
  },
  {
    id: 'lcd',
    name: 'LCD welcome',
    description: 'A 16x2 HD44780 display driven directly in 4-bit mode.',
    create: lcdExample,
  },
  {
    id: 'keypad',
    name: 'Keypad reader',
    description: 'Scan a 4x4 membrane keypad and print pressed keys.',
    create: keypadExample,
  },
  {
    id: 'dht',
    name: 'DHT22 climate',
    description: 'The DHT library reads simulated temperature and humidity.',
    create: dhtExample,
  },
];
