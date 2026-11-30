import type { Tool } from './types';

const FUNCS: Record<string, (...x: number[]) => number> = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  ln: Math.log, log: Math.log10, log2: Math.log2, exp: Math.exp, min: Math.min, max: Math.max, pow: Math.pow,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI };

/**
 * Evaluates arithmetic without `eval`: a small recursive-descent parser over
 * + - * / % ^, parentheses, unary minus, constants and a fixed set of math functions.
 */
export function evaluate(expr: string): number {
  const src = expr.replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/,(?=\d{3}\b)/g, '');
  let i = 0;
  const peek = () => src[i];
  const eat = (c: string) => (src[i] === c ? (i++, true) : false);
  const fail = (msg: string): never => {
    throw new Error(`${msg} at position ${i + 1}`);
  };

  function expression(): number {
    let v = term();
    for (;;) {
      if (eat('+')) v += term();
      else if (eat('-')) v -= term();
      else return v;
    }
  }
  function term(): number {
    let v = power();
    for (;;) {
      if (eat('*')) v *= power();
      else if (eat('/')) v /= power();
      else if (eat('%')) v %= power();
      else return v;
    }
  }
  function power(): number {
    const base = unary();
    return eat('^') ? base ** power() : base; // right-associative
  }
  function unary(): number {
    if (eat('-')) return -unary();
    if (eat('+')) return unary();
    return primary();
  }
  function primary(): number {
    if (eat('(')) {
      const v = expression();
      if (!eat(')')) fail('Expected )');
      return v;
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      return Number(num[0]);
    }
    const id = /^[a-z][a-z0-9]*/i.exec(src.slice(i));
    if (id) {
      i += id[0].length;
      const name = id[0].toLowerCase();
      if (name in CONSTS) return CONSTS[name]!;
      const fn = FUNCS[name];
      if (!fn) fail(`Unknown name "${id[0]}"`);
      if (!eat('(')) fail(`Expected ( after ${name}`);
      const args = [expression()];
      while (eat(',')) args.push(expression());
      if (!eat(')')) fail('Expected )');
      return fn!(...args);
    }
    return fail(peek() === undefined ? 'Unexpected end' : `Unexpected "${peek()}"`);
  }

  const v = expression();
  if (i < src.length) fail(`Unexpected "${peek()}"`);
  return v;
}

export const calculator: Tool<{ expression: string }> = {
  name: 'calculator',
  title: 'Calculator',
  risk: 'none',
  description: 'Evaluate an arithmetic expression exactly. Supports + - * / % ^, parentheses, pi, e and functions sqrt, abs, round, floor, ceil, sin, cos, tan, ln, log, log2, exp, min, max, pow.',
  parameters: { type: 'object', properties: { expression: { type: 'string', description: 'e.g. "(1200 * 1.07^5) - 300"' } }, required: ['expression'] },
  async run({ expression }) {
    try {
      const v = evaluate(String(expression));
      if (!Number.isFinite(v)) return { content: `Result is not a finite number (${v}).`, isError: true };
      return { content: String(Number.parseFloat(v.toPrecision(15))) };
    } catch (err) {
      return { content: err instanceof Error ? err.message : String(err), isError: true };
    }
  },
};
