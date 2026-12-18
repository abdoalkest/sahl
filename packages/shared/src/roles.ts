/**
 * SAHL roles.
 *
 * The five roles are fixed by the specification (section 3). Every role has its
 * own registration form, its own dashboard and its own permission set; the
 * backend is the final authority on what a role may do.
 */
export const ROLES = [
  'STUDENT',
  'DRIVER',
  'PROPERTY_OWNER',
  'RESTAURANT_OWNER',
  'ADMIN',
] as const;

export type Role = (typeof ROLES)[number];

/** Roles a person can choose on the public "create account" page (spec 4.1). */
export const SELF_REGISTERABLE_ROLES = [
  'STUDENT',
  'DRIVER',
  'PROPERTY_OWNER',
  'RESTAURANT_OWNER',
] as const satisfies readonly Role[];

export type SelfRegisterableRole = (typeof SELF_REGISTERABLE_ROLES)[number];

export const ROLE_LABELS: Record<Role, { ar: string; en: string }> = {
  STUDENT: { ar: 'طالب', en: 'Student' },
  DRIVER: { ar: 'سائق', en: 'Driver' },
  PROPERTY_OWNER: { ar: 'صاحب سكن', en: 'Property owner' },
  RESTAURANT_OWNER: { ar: 'صاحب مطعم أو كافيه', en: 'Restaurant or cafe owner' },
  ADMIN: { ar: 'مدير النظام', en: 'Administrator' },
};

/** Where each role lands after sign-in. */
export const ROLE_HOME_PATH: Record<Role, string> = {
  STUDENT: '/dashboard/student',
  DRIVER: '/dashboard/driver',
  PROPERTY_OWNER: '/dashboard/property',
  RESTAURANT_OWNER: '/dashboard/restaurant',
  ADMIN: '/dashboard/admin',
};
