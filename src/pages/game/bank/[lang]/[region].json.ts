/**
 * Static question bank for Last Mind Standing, one file per map region:
 * /game/bank/en/bayou.json … Built from the lesson MDX at build time, so every
 * question a course adds becomes ammunition with no extra work. Splitting by
 * region keeps the first download small (the match fetches where you land
 * first and the rest in the background).
 *
 * Questions that only make sense next to their lesson ("the table above",
 * "card C") are left out; see context-filter.ts. Spanish reuses the English
 * verdict for the same question so both banks match.
 */
import type { APIRoute, GetStaticPaths } from 'astro';
import { getLessons, getTopics } from '@/lib/content';
import { buildBank, extractQuestions, type ExtractedQ } from '@/lib/royale/bank-build';
import { contextReason, contextReasonEs } from '@/lib/royale/context-filter';
import { REGIONS, regionOfTags } from '@/lib/royale/config';
import type { Lang } from '@/i18n/utils';
import type { Bank, RegionId } from '@/lib/royale/types';

export const getStaticPaths: GetStaticPaths = () =>
  (['en', 'es'] as const).flatMap((lang) => REGIONS.map((r) => ({ params: { lang, region: r.id } })));

interface LessonQs {
  topic: string;
  lesson: string;
  questions: ExtractedQ[];
}

const extracted = new Map<Lang, Promise<LessonQs[]>>();
const banks = new Map<Lang, Promise<Record<RegionId, Bank>>>();

function extractAll(lang: Lang): Promise<LessonQs[]> {
  if (!extracted.has(lang))
    extracted.set(
      lang,
      getLessons(lang).then((ls) => ls.map((l) => ({ topic: l.topicSlug, lesson: l.lessonSlug, questions: extractQuestions(l.entry.body ?? '') }))),
    );
  return extracted.get(lang)!;
}

async function banksFor(lang: Lang): Promise<Record<RegionId, Bank>> {
  const topics = await getTopics(lang);
  const mine = await extractAll(lang);
  const english = new Map((lang === 'en' ? mine : await extractAll('en')).map((l) => [`${l.topic}/${l.lesson}`, l.questions]));
  let total = 0;
  let dropped = 0;
  const lessons = mine.map((l) => {
    const ref = english.get(`${l.topic}/${l.lesson}`);
    const aligned = !!ref && ref.length === l.questions.length;
    const questions = l.questions.filter((q, i) => {
      const reason = lang === 'en' ? contextReason(q.q, q.o) : aligned ? contextReason(ref![i].q, ref![i].o) : contextReasonEs(q.q, q.o);
      total += 1;
      if (reason) dropped += 1;
      return !reason;
    });
    return { ...l, questions };
  });
  console.info(`[last-mind-standing] ${lang} bank: kept ${total - dropped} of ${total} questions (${dropped} need their lesson's context)`);
  const out = {} as Record<RegionId, Bank>;
  for (const r of REGIONS) {
    const slugs = topics.filter((t) => regionOfTags(t.entry.data.tags) === r.id).map((t) => t.slug);
    const keep = new Set(slugs);
    out[r.id] = buildBank(
      slugs,
      lessons.filter((l) => keep.has(l.topic)),
    );
  }
  return out;
}

export const GET: APIRoute = async ({ params }) => {
  const lang = params.lang as Lang;
  if (!banks.has(lang)) banks.set(lang, banksFor(lang));
  const all = await banks.get(lang)!;
  return new Response(JSON.stringify(all[params.region as RegionId]), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
