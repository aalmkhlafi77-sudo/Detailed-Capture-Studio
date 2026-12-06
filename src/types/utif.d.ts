declare module 'utif' {
  export function decode(buf: ArrayBuffer | Uint8Array): Array<Record<string, unknown> & { width: number; height: number; data: Uint8Array }>;
  export function decodeImage(buf: ArrayBuffer | Uint8Array, ifd: Record<string, unknown>): void;
  export function toRGBA8(ifd: Record<string, unknown>): Uint8Array;
  export function encodeImage(
    rgba: ArrayLike<number> | Uint8Array | Uint8ClampedArray,
    w: number,
    h: number,
    metadata?: Record<string, unknown>
  ): ArrayBuffer;
}
