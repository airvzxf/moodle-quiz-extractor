/** English and Spanish share the rule: only 1 is singular (0 takes the plural). */
export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}
