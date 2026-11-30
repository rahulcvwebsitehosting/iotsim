declare module '@horang-corp/avr-gcc-wasm/firmware-builder' {
  export interface BuildFirmwareOptions {
    source?: string;
    sensors?: string[];
    assetsBase?: string | URL;
  }

  export interface BuildFirmwareResult {
    hex: string;
    flashBytes: number;
    fitsTarget: boolean;
    bytes: number;
    hexBytes: number;
    objectCount: number;
    target: {
      mcu: string;
      board: string;
      appFlashBytes: number;
    };
    timings: Record<string, number>;
  }

  export const SENSOR: {
    OLED: string;
    TOF: string;
  };

  export function setAssetsBase(base: string | URL): void;
  export function buildFirmware(options?: BuildFirmwareOptions | string[]): Promise<BuildFirmwareResult>;
}
