declare const __BUILD__: string;

// Not yet in TypeScript's DOM library.
interface DetectedBarcode {
  rawValue: string;
  format: string;
}
declare class BarcodeDetector {
  constructor(options?: { formats: string[] });
  static getSupportedFormats(): Promise<string[]>;
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}
