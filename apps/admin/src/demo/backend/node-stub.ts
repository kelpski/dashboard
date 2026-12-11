/** Stubs for Node built-ins referenced (but not used) by the server code in the demo. */
export const timingSafeEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
export const createSign = () => { throw new Error('Not available in the demo'); };
export const promisify = (f: unknown) => f;
export const existsSync = () => false;
export const readdirSync = () => [];
export const readFileSync = () => '';
export const fileURLToPath = (u: string | URL) => String(u);
export const join = (...p: string[]) => p.join('/');
export default {};
