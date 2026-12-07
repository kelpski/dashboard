import type { Context } from 'hono';
import { ZodError, type ZodTypeAny, type output } from 'zod';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const badRequest = (code: string, msg: string, details?: unknown) => new ApiError(400, code, msg, details);
export const unauthorized = (msg = 'Please sign in.', code = 'unauthorized') => new ApiError(401, code, msg);
export const forbidden = (msg = 'Your role does not allow this.') => new ApiError(403, 'forbidden', msg);
export const notFound = (what = 'Record') => new ApiError(404, 'not_found', `${what} not found.`);
export const conflict = (code: string, msg: string) => new ApiError(409, code, msg);
export const unavailable = (code: string, msg: string) => new ApiError(503, code, msg);

export async function body<S extends ZodTypeAny>(c: Context, schema: S): Promise<output<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw badRequest('invalid_json', 'Request body must be JSON.');
  }
  return parse(schema, raw);
}

export function parse<S extends ZodTypeAny>(schema: S, raw: unknown): output<S> {
  try {
    return schema.parse(raw);
  } catch (e) {
    if (e instanceof ZodError) {
      const fields: Record<string, string> = {};
      for (const i of e.issues) fields[i.path.join('.') || '_'] ??= i.message;
      throw badRequest('validation_failed', e.issues[0]?.message ?? 'Invalid input', { fields });
    }
    throw e;
  }
}

export function clientIp(c: Context): string {
  return c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || 'local';
}

/** Turns rows into RFC 4180 CSV. Cells starting with = + - @ are prefixed to stop formula injection. */
export function toCsv(rows: Record<string, unknown>[], columns?: { key: string; label: string }[]): string {
  const cols = columns ?? Object.keys(rows[0] ?? {}).map((k) => ({ key: k, label: k }));
  const cell = (v: unknown) => {
    if (v == null) return '';
    let s = v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.map((c) => cell(c.label)).join(','), ...rows.map((r) => cols.map((c) => cell(r[c.key])).join(','))].join('\r\n');
}
