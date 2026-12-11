/** Demo replacement for hono/cookie: the in-browser API keeps its cookies in localStorage. */
const KEY = 'rs.cc.demo.cookies';
const jar = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
};
const save = (j: Record<string, string>) => localStorage.setItem(KEY, JSON.stringify(j));

export function getCookie(_c: unknown, name?: string): any {
  const j = jar();
  return name ? j[name] : j;
}
export function setCookie(_c: unknown, name: string, value: string) {
  save({ ...jar(), [name]: value });
}
export function deleteCookie(_c: unknown, name: string) {
  const j = jar();
  const old = j[name];
  delete j[name];
  save(j);
  return old;
}
export const demoCookie = { get: (n: string) => jar()[n], set: (n: string, v: string) => save({ ...jar(), [n]: v }), clear: () => localStorage.removeItem(KEY) };
