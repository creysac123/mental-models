/**
 * Client-side question bank: region files are fetched on demand and merged
 * into one append-only array, so a question index stays valid for the whole
 * session even while more regions stream in.
 */
import type { Bank, BankQ, RegionId } from '@/lib/royale/types';

export interface LoadedQ extends BankQ {
  /** Topic slug. */
  s: string;
  /** Lesson slug. */
  ls: string;
  /** Stable key across builds: topic/lesson#hash(question). */
  key: string;
}

export interface QuestionBank {
  qs: LoadedQ[];
  byTopic: Map<string, number[]>;
  byKey: Map<string, number>;
  loaded: Set<RegionId>;
}

export function hashText(str: string): string {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = (Math.imul(h, 33) ^ str.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export function emptyBank(): QuestionBank {
  return { qs: [], byTopic: new Map(), byKey: new Map(), loaded: new Set() };
}

/** Merge one region file into the bank (idempotent per region). */
export function mergeBank(target: QuestionBank, region: RegionId, file: Bank): void {
  if (target.loaded.has(region)) return;
  target.loaded.add(region);
  for (const q of file.qs) {
    const topic = file.topics[q.t];
    if (!topic) continue;
    const ls = topic.L[q.l] ?? '';
    const key = `${topic.s}/${ls}#${hashText(q.q)}`;
    if (target.byKey.has(key)) continue;
    const idx = target.qs.push({ ...q, s: topic.s, ls, key }) - 1;
    target.byKey.set(key, idx);
    const list = target.byTopic.get(topic.s);
    if (list) list.push(idx);
    else target.byTopic.set(topic.s, [idx]);
  }
}

const banks = new Map<string, QuestionBank>();
const inflight = new Map<string, Promise<void>>();

export function bankFor(lang: string): QuestionBank {
  let b = banks.get(lang);
  if (!b) {
    b = emptyBank();
    banks.set(lang, b);
  }
  return b;
}

/** Fetch a region's questions once; resolves when merged (errors are swallowed and retried next call). */
export function loadRegion(lang: string, region: RegionId): Promise<void> {
  const bank = bankFor(lang);
  if (bank.loaded.has(region)) return Promise.resolve();
  const id = `${lang}/${region}`;
  let p = inflight.get(id);
  if (!p) {
    p = fetch(`/game/bank/${lang}/${region}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<Bank>) : Promise.reject(new Error(String(r.status)))))
      .then((file) => mergeBank(bank, region, file))
      .finally(() => inflight.delete(id));
    inflight.set(id, p);
  }
  return p.catch(() => {});
}

/** Words a player must read for a question (sets the shot clock). */
export function wordCount(q: Pick<BankQ, 'q' | 'o'>): number {
  const text = `${q.q} ${q.o.join(' ')}`;
  return text.split(/\s+/).filter(Boolean).length;
}
