import { usePublicHome } from '../usePublicHome';
import { useLocale } from '../../../i18n/LocaleContext';

/** The real rows behind every direction: counts and rows come from the API, never from a fixture. */
export function useHomeData() {
  const { state } = usePublicHome();
  const { locale, toggleLocale } = useLocale();
  const data = state.status === 'ready' ? state.data : null;
  const collections = data?.collections ?? null;

  const counts = collections
    ? {
        housing: collections.properties.length,
        rides: collections.trips.length,
        offers: collections.offers.length,
        study: collections.studySpots.length,
      }
    : null;

  const L = (ar: string, en: string) => (locale === 'ar' ? ar : en);

  return { state, collections, counts, locale, toggleLocale, L };
}

export const HOME_IMAGES = {
  room: '/img/home/room-calm.jpg',
  road: '/img/home/road-calm.jpg',
  food: '/img/home/food-calm.jpg',
  light: '/img/home/arch-calm.jpg',
  desk: '/img/home/desk-calm.jpg',
} as const;
