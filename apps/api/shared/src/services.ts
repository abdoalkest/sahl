/**
 * The public service catalogue.
 *
 * The restaurant and cafe business is a provider type that publishes its food
 * as offers (owner amendment, 18 Dec 2026): there is no public restaurants and
 * cafes section and no restaurant listing page. Restaurants therefore appear in
 * the platform through the offers service, not as a service of their own.
 */
export const SERVICES = ['transport', 'housing', 'study-spots', 'offers'] as const;

export type ServiceKey = (typeof SERVICES)[number];

export type ServiceDefinition = {
  key: ServiceKey;
  path: string;
  label: { ar: string; en: string };
  description: { ar: string; en: string };
  /** Icon name resolved by the web design system. */
  icon: 'bus' | 'home' | 'book' | 'tag';
};

export const SERVICE_CATALOGUE: readonly ServiceDefinition[] = [
  {
    key: 'transport',
    path: '/transport',
    label: { ar: 'المواصلات', en: 'Transportation' },
    description: {
      ar: 'رحلات بين طنطا والجامعة، مقاعد متاحة، وسائقون موثّقون.',
      en: 'Trips between Tanta and the university, seats available, verified drivers.',
    },
    icon: 'bus',
  },
  {
    key: 'housing',
    path: '/housing',
    label: { ar: 'السكن الطلابي', en: 'Student housing' },
    description: {
      ar: 'شقق وغرف للإيجار، من ملاك تم مراجعة مستنداتهم.',
      en: 'Apartments and rooms for rent, from owners whose documents were reviewed.',
    },
    icon: 'home',
  },
  {
    key: 'study-spots',
    path: '/study-spots',
    label: { ar: 'أماكن المذاكرة', en: 'Study spots' },
    description: {
      ar: 'مكتبات وكافيهات هادئة ومساحات عمل قريبة من الجامعة.',
      en: 'Libraries, quiet cafes and workspaces close to the university.',
    },
    icon: 'book',
  },
  {
    key: 'offers',
    path: '/offers',
    label: { ar: 'عروض الطلاب', en: 'Student offers' },
    description: {
      ar: 'عروض وأطعمة من المطاعم والكافيهات والمتاجر، معتمدة من الإدارة.',
      en: 'Offers and food from restaurants, cafes and shops, approved by the team.',
    },
    icon: 'tag',
  },
] as const;

export const SERVICE_BY_KEY: Record<ServiceKey, ServiceDefinition> = Object.fromEntries(
  SERVICE_CATALOGUE.map((service) => [service.key, service]),
) as Record<ServiceKey, ServiceDefinition>;

/** Business types that can publish offers (spec 2.5, plus the 18 Dec amendment). */
export const BUSINESS_TYPES = ['RESTAURANT', 'CAFE', 'STORE', 'SERVICE_PROVIDER'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const BUSINESS_TYPE_LABELS: Record<BusinessType, { ar: string; en: string }> = {
  RESTAURANT: { ar: 'مطعم', en: 'Restaurant' },
  CAFE: { ar: 'كافيه', en: 'Cafe' },
  STORE: { ar: 'متجر', en: 'Shop' },
  SERVICE_PROVIDER: { ar: 'مقدم خدمة', en: 'Service provider' },
};
