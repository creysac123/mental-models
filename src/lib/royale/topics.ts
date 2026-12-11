/**
 * Build-time data for Last Mind Standing: every course as a weapon, in ladder
 * order, with its region on the map and its lessons (the weapon's upgrades).
 */
import { getLessons, getTopics } from '@/lib/content';
import { localizePath, type Lang } from '@/i18n/utils';
import { regionOfTags } from '@/lib/royale/config';
import type { TopicMeta } from '@/lib/royale/types';

const LEVEL = { beginner: 0, intermediate: 1, advanced: 2, expert: 3 } as const;

export async function getTopicMetas(lang: Lang): Promise<TopicMeta[]> {
  const topics = await getTopics(lang);
  return Promise.all(
    topics.map(async (tp) => {
      const d = tp.entry.data;
      const lessons = await getLessons(lang, tp.slug);
      return {
        slug: tp.slug,
        title: d.title,
        short: d.title.split(':')[0].trim(),
        tagline: d.tagline ?? '',
        description: d.description,
        icon: d.icon,
        level: LEVEL[d.difficulty],
        region: regionOfTags(d.tags),
        href: localizePath(`/${tp.slug}`, lang),
        lessons: lessons.map((l) => ({
          slug: l.lessonSlug,
          title: l.entry.data.title,
          href: localizePath(`/${tp.slug}/${l.lessonSlug}`, lang),
        })),
      };
    }),
  );
}
