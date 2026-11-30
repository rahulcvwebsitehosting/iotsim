import type { Project } from './types';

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

export function blinkExample(): Project {
  return {
    schemaVersion: 1,
    name: 'Blink',
    board: { id: 'uno1', type: 'arduino-uno', x: 60, y: 80, rotation: 0 },
    parts: [
      {
        id: 'r1',
        type: 'wokwi-resistor',
        x: 370,
        y: 300,
        rotation: 0,
        properties: { value: '220' },
      },
      {
        id: 'led1',
        type: 'wokwi-led',
        x: 460,
        y: 290,
        rotation: 0,
        properties: { color: 'red' },
      },
    ],
    wires: [
      {
        id: 'w1',
        from: { part: 'uno1', pin: '13' },
        to: { part: 'r1', pin: '1' },
        color: '#22c55e',
      },
      {
        id: 'w2',
        from: { part: 'r1', pin: '2' },
        to: { part: 'led1', pin: 'A' },
        color: '#22c55e',
      },
      {
        id: 'w3',
        from: { part: 'led1', pin: 'C' },
        to: { part: 'uno1', pin: 'GND.2' },
        color: '#475569',
      },
    ],
    sketch: BLINK_SKETCH,
  };
}

export function buttonExample(): Project {
  return {
    schemaVersion: 1,
    name: 'Button + LED',
    board: { id: 'uno1', type: 'arduino-uno', x: 60, y: 80, rotation: 0 },
    parts: [
      {
        id: 'btn1',
        type: 'wokwi-pushbutton',
        x: 380,
        y: 320,
        rotation: 0,
        properties: { label: 'PRESS' },
      },
      {
        id: 'r1',
        type: 'wokwi-resistor',
        x: 370,
        y: 130,
        rotation: 0,
        properties: { value: '220' },
      },
      {
        id: 'led1',
        type: 'wokwi-led',
        x: 450,
        y: 120,
        rotation: 0,
        properties: { color: 'green' },
      },
    ],
    wires: [
      {
        id: 'w1',
        from: { part: 'uno1', pin: '2' },
        to: { part: 'btn1', pin: '1.l' },
        color: '#22c55e',
      },
      {
        id: 'w2',
        from: { part: 'btn1', pin: '2.r' },
        to: { part: 'uno1', pin: 'GND.1' },
        color: '#475569',
      },
      {
        id: 'w3',
        from: { part: 'uno1', pin: '13' },
        to: { part: 'r1', pin: '1' },
        color: '#22c55e',
      },
      {
        id: 'w4',
        from: { part: 'r1', pin: '2' },
        to: { part: 'led1', pin: 'A' },
        color: '#22c55e',
      },
      {
        id: 'w5',
        from: { part: 'led1', pin: 'C' },
        to: { part: 'uno1', pin: 'GND.2' },
        color: '#475569',
      },
    ],
    sketch: BUTTON_SKETCH,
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
    description: 'Uno + resistor + LED on pin 13, with Serial output',
    create: blinkExample,
  },
  {
    id: 'button',
    name: 'Button + LED',
    description: 'Pushbutton on pin 2, LED on pin 13',
    create: buttonExample,
  },
];
