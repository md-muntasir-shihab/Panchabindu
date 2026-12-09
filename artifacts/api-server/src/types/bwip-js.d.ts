// Minimal local typing for bwip-js. The package ships its own .d.ts behind a package `exports`
// map that the server tsconfig does not resolve, so declare only the API this project uses.
declare module 'bwip-js' {
  export interface ToBufferOptions {
    bcid: string;
    text: string;
    scale?: number;
    height?: number;
    width?: number;
    includetext?: boolean;
    textxalign?: string;
    backgroundcolor?: string;
  }

  export function toBuffer(options: ToBufferOptions): Promise<Buffer>;

  const bwipjs: { toBuffer: typeof toBuffer };
  export default bwipjs;
}
