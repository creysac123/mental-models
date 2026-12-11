/**
 * Build-time data for the progress hub: every course in ladder order with its
 * lessons, so the hub can compute "up next" and mastery client-side.
 */
import { getLessons, getTopics } from '@/lib/content';
import { localizePath, type Lang } from '@/i18n/utils';
import type { HubCourse } from '@/components/react/game/PlayHub';

export async function getHubCourses(lang: Lang): Promise<HubCourse[]> {
  const topics = await getTopics(lang);
  return Promise.all(
    topics.map(async (tp) => {
      const lessons = await getLessons(lang, tp.slug);
      return {
        slug: tp.slug,
        title: tp.entry.data.title,
        icon: tp.entry.data.icon,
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
