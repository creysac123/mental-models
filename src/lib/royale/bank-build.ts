/**
 * Build-time question bank for Last Mind Standing.
 *
 * Every lesson already ships multiple-choice questions as island props
 * (`<MCQ>`, `<Quiz questions={…}>`, `<FinalExam questions={…}>`). This module
 * parses the raw MDX (remark-mdx, the same parser `check-island-latex` uses),
 * turns those props into plain values WITHOUT eval (a tiny ESTree → value
 * walker), and keeps the single-answer questions the game can fire in a fight.
 *
 * Server-only: imported by `src/pages/game/bank/[lang].json.ts`.
 */
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMdx from 'remark-mdx';
import remarkMath from 'remark-math';
import { visit } from 'unist-util-visit';
import type { Bank, BankQ } from '@/lib/royale/types';

const processor = unified().use(remarkParse).use(remarkMdx).use(remarkMath);

/** Convert a literal-only ESTree expression into a JS value (undefined if not literal). */
function literal(node: any): unknown {
  if (!node) return undefined;
  switch (node.type) {
    case 'Literal':
      return node.value;
    case 'TemplateLiteral':
      return node.expressions.length === 0 ? node.quasis.map((q: any) => q.value.cooked).join('') : undefined;
    case 'ArrayExpression':
      return node.elements.map((el: any) => literal(el));
    case 'ObjectExpression': {
      const out: Record<string, unknown> = {};
      for (const p of node.properties) {
        if (p.type !== 'Property' || p.computed) continue;
        const key = p.key.type === 'Identifier' ? p.key.name : String(p.key.value);
        out[key] = literal(p.value);
      }
      return out;
    }
    case 'UnaryExpression':
      if (node.operator === '-' && node.argument.type === 'Literal') return -node.argument.value;
      return undefined;
    case 'Identifier':
      if (node.name === 'undefined') return undefined;
      return undefined;
    default:
      return undefined;
  }
}

/** Read the JSX attributes of an MDX element as plain values. */
function propsOf(node: any): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const attr of node.attributes ?? []) {
    if (attr.type !== 'mdxJsxAttribute') continue;
    if (attr.value === null || attr.value === undefined) props[attr.name] = true;
    else if (typeof attr.value === 'string') props[attr.name] = attr.value;
    else {
      const program = attr.value.data?.estree;
      const stmt = program?.body?.[0];
      props[attr.name] = stmt?.type === 'ExpressionStatement' ? literal(stmt.expression) : undefined;
    }
  }
  return props;
}

interface RawMcq {
  question?: unknown;
  options?: unknown;
  correct?: unknown;
  explanation?: unknown;
  allowMultiple?: unknown;
  pretest?: unknown;
}

/** Normalise one MCQ-shaped prop bag into a fight-ready question (single answer only). */
export function normalise(raw: RawMcq): { q: string; o: string[]; c: number; e?: string } | null {
  if (typeof raw.question !== 'string' || !Array.isArray(raw.options)) return null;
  if (raw.allowMultiple === true) return null;
  const texts: string[] = [];
  const flagged: number[] = [];
  raw.options.forEach((opt, i) => {
    if (typeof opt === 'string') texts.push(opt);
    else if (opt && typeof opt === 'object' && typeof (opt as { text?: unknown }).text === 'string') {
      texts.push((opt as { text: string }).text);
      if ((opt as { correct?: unknown }).correct === true) flagged.push(i);
    } else texts.push('');
  });
  if (texts.some((t) => !t.trim()) || texts.length < 2 || texts.length > 6) return null;
  let correct: number[] = flagged;
  if (correct.length === 0) {
    if (typeof raw.correct === 'number') correct = [raw.correct];
    else if (Array.isArray(raw.correct)) correct = raw.correct.filter((n): n is number => typeof n === 'number');
  }
  if (correct.length !== 1 || correct[0] < 0 || correct[0] >= texts.length) return null;
  const q = raw.question.trim();
  if (!q) return null;
  const e = typeof raw.explanation === 'string' && raw.explanation.trim() ? raw.explanation.trim() : undefined;
  return { q, o: texts.map((t) => t.trim()), c: correct[0], ...(e ? { e } : {}) };
}

export interface ExtractedQ {
  q: string;
  o: string[];
  c: number;
  e?: string;
  k: 0 | 1 | 2;
}

/** Every fight-ready question in one lesson body, in document order. `k`: 0 lesson, 1 pretest, 2 final exam. */
export function extractQuestions(body: string): ExtractedQ[] {
  const out: ExtractedQ[] = [];
  let tree;
  try {
    tree = processor.parse(body);
  } catch {
    return out;
  }
  visit(tree, ['mdxJsxFlowElement', 'mdxJsxTextElement'], (node: any) => {
    const name = node.name as string | null;
    if (name !== 'MCQ' && name !== 'Quiz' && name !== 'FinalExam') return;
    const props = propsOf(node);
    if (name === 'MCQ') {
      const n = normalise(props);
      if (n) out.push({ ...n, k: props.pretest === true ? 1 : 0 });
      return;
    }
    const list = props.questions;
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const n = normalise(item as RawMcq);
      if (n) out.push({ ...n, k: name === 'FinalExam' ? 2 : 0 });
    }
  });
  return out;
}

export interface BankSourceLesson {
  topic: string;
  lesson: string;
  /** From extractQuestions, already filtered. */
  questions: ExtractedQ[];
}

/**
 * Assemble the bank. `topicOrder` fixes topic indices; lessons keep the order
 * given. Duplicate question texts inside one topic are dropped.
 */
export function buildBank(topicOrder: string[], lessons: BankSourceLesson[]): Bank {
  const topicIdx = new Map(topicOrder.map((s, i) => [s, i]));
  const topics = topicOrder.map((s) => ({ s, L: [] as string[] }));
  const qs: BankQ[] = [];
  const seen = new Set<string>();
  for (const l of lessons) {
    const t = topicIdx.get(l.topic);
    if (t === undefined) continue;
    let li = topics[t].L.indexOf(l.lesson);
    if (li < 0) li = topics[t].L.push(l.lesson) - 1;
    for (const q of l.questions) {
      const key = `${t}|${q.q}`;
      if (seen.has(key)) continue;
      seen.add(key);
      qs.push({ t, l: li, ...q });
    }
  }
  return { v: 1, topics, qs };
}
