/** Minimal typing for the two Node file helpers used by the PDF test (the app itself never touches the file system). */
declare module 'node:fs' {
  export function readFileSync(path: string): { toString(encoding: 'base64'): string };
  export function writeFileSync(path: string, data: Uint8Array): void;
}
