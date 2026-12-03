/**
 * Measures the duty cycle of a set of output pins.
 *
 * The simulator samples the driven level of every interesting pin at a fixed
 * rate (about 8 kHz) and divides the number of high samples by the number of
 * samples. That average is what drives an LED's brightness, so a dimmed LED
 * does not flicker on and off between frames.
 */
export class DutyCounter {
  private high = new Map<string, number>();
  private samples = 0;

  /** Number of samples taken since the last reset. */
  get sampleCount(): number {
    return this.samples;
  }

  /** Forgets every sample; called at the start of each animation frame. */
  reset(): void {
    this.high.clear();
    this.samples = 0;
  }

  /** Takes one sample of every pin. */
  sample(pins: Iterable<string>, isHigh: (pin: string) => boolean): void {
    for (const pin of pins) {
      if (isHigh(pin)) this.high.set(pin, (this.high.get(pin) ?? 0) + 1);
    }
    this.samples += 1;
  }

  /** The fraction of samples in which the pin was high, between 0 and 1. */
  duty(pin: string): number {
    if (this.samples === 0) return 0;
    return (this.high.get(pin) ?? 0) / this.samples;
  }
}
