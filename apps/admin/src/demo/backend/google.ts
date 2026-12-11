/** Demo replacement for server/src/services/google.ts: Google is not connected in the demo. */
export const googleStatus = () => ({ ga4: 'not_configured', searchConsole: 'not_configured' }) as const;
export async function ga4Report(_r: unknown): Promise<any> { throw new Error('Google Analytics is not configured in the demo.'); }
export async function searchConsoleReport(_r: unknown): Promise<any> { throw new Error('Search Console is not configured in the demo.'); }
