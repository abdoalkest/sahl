import type { Role } from '@sahl/shared';

export type NavItem = {
  key: string;
  label: { ar: string; en: string };
  /** Icon key resolved by the shell. */
  icon: string;
  /** Items that only open after verification are marked, never hidden. */
  needsVerification?: boolean;
};

export type NavGroup = { title: { ar: string; en: string }; items: NavItem[] };

/**
 * Dashboard navigation per role, taken from sections 7 to 11 of the
 * specification, adjusted for the owner's 18 Dec 2026 decision: the restaurant
 * dashboard keeps offers, orders, delivery and pickup and its reports, and has
 * no menu or table management.
 */
export const DASHBOARD_NAV: Record<Role, NavGroup[]> = {
  STUDENT: [
    {
      title: { ar: 'حسابي', en: 'My account' },
      items: [
        { key: 'overview', label: { ar: 'نظرة عامة', en: 'Overview' }, icon: 'chart' },
        { key: 'profile', label: { ar: 'بياناتي', en: 'My profile' }, icon: 'user' },
        { key: 'verification', label: { ar: 'حالة التوثيق', en: 'Verification' }, icon: 'shield' },
        { key: 'notifications', label: { ar: 'الإشعارات', en: 'Notifications' }, icon: 'bell' },
        { key: 'settings', label: { ar: 'الإعدادات', en: 'Settings' }, icon: 'settings' },
      ],
    },
    {
      title: { ar: 'خدماتي', en: 'My services' },
      items: [
        { key: 'transport', label: { ar: 'حجوزاتي في المواصلات', en: 'My rides' }, icon: 'bus' },
        { key: 'housing', label: { ar: 'طلبات السكن', en: 'Housing requests' }, icon: 'home' },
        { key: 'study', label: { ar: 'أماكن المذاكرة المحفوظة', en: 'Saved study spots' }, icon: 'book' },
        { key: 'orders', label: { ar: 'طلبات العروض', en: 'Offer orders' }, icon: 'tag' },
        { key: 'favorites', label: { ar: 'المفضلة', en: 'Favourites' }, icon: 'heart' },
        { key: 'reviews', label: { ar: 'تقييماتي', en: 'My reviews' }, icon: 'check' },
        { key: 'complaints', label: { ar: 'الشكاوى والبلاغات', en: 'Complaints' }, icon: 'alert' },
      ],
    },
  ],
  DRIVER: [
    {
      title: { ar: 'الحساب', en: 'Account' },
      items: [
        { key: 'overview', label: { ar: 'نظرة عامة', en: 'Overview' }, icon: 'chart' },
        { key: 'profile', label: { ar: 'بياناتي', en: 'My profile' }, icon: 'user' },
        { key: 'verification', label: { ar: 'التوثيق', en: 'Verification' }, icon: 'shield' },
        { key: 'vehicles', label: { ar: 'السيارات', en: 'Vehicles' }, icon: 'bus' },
      ],
    },
    {
      title: { ar: 'الرحلات', en: 'Rides' },
      items: [
        { key: 'rides', label: { ar: 'رحلاتي', en: 'My rides' }, icon: 'list', needsVerification: true },
        { key: 'add-ride', label: { ar: 'إضافة رحلة', en: 'Add a ride' }, icon: 'plus', needsVerification: true },
        { key: 'bookings', label: { ar: 'طلبات الحجز', en: 'Booking requests' }, icon: 'users' },
        { key: 'history', label: { ar: 'سجل الرحلات', en: 'History' }, icon: 'clock' },
        { key: 'reviews', label: { ar: 'التقييمات', en: 'Reviews' }, icon: 'check' },
        { key: 'complaints', label: { ar: 'الشكاوى عليّ', en: 'Complaints' }, icon: 'alert' },
        { key: 'settings', label: { ar: 'الإعدادات', en: 'Settings' }, icon: 'settings' },
      ],
    },
  ],
  PROPERTY_OWNER: [
    {
      title: { ar: 'الحساب', en: 'Account' },
      items: [
        { key: 'overview', label: { ar: 'نظرة عامة', en: 'Overview' }, icon: 'chart' },
        { key: 'profile', label: { ar: 'بياناتي', en: 'My profile' }, icon: 'user' },
        { key: 'verification', label: { ar: 'التوثيق', en: 'Verification' }, icon: 'shield' },
      ],
    },
    {
      title: { ar: 'العقارات', en: 'Properties' },
      items: [
        { key: 'properties', label: { ar: 'عقاراتي', en: 'My properties' }, icon: 'home' },
        { key: 'add-property', label: { ar: 'إضافة عقار', en: 'Add a property' }, icon: 'plus', needsVerification: true },
        { key: 'requests', label: { ar: 'طلبات السكن', en: 'Housing requests' }, icon: 'users' },
        { key: 'history', label: { ar: 'السجل', en: 'History' }, icon: 'clock' },
        { key: 'reviews', label: { ar: 'التقييمات', en: 'Reviews' }, icon: 'check' },
        { key: 'complaints', label: { ar: 'الشكاوى عليّ', en: 'Complaints' }, icon: 'alert' },
        { key: 'settings', label: { ar: 'الإعدادات', en: 'Settings' }, icon: 'settings' },
      ],
    },
  ],
  RESTAURANT_OWNER: [
    {
      title: { ar: 'النشاط', en: 'Business' },
      items: [
        { key: 'overview', label: { ar: 'نظرة عامة', en: 'Overview' }, icon: 'chart' },
        { key: 'profile', label: { ar: 'بيانات النشاط', en: 'Business profile' }, icon: 'store' },
        { key: 'verification', label: { ar: 'التوثيق التجاري', en: 'Business verification' }, icon: 'shield' },
      ],
    },
    {
      title: { ar: 'التشغيل', en: 'Operations' },
      items: [
        { key: 'offers', label: { ar: 'العروض والأكل', en: 'Offers and food' }, icon: 'tag', needsVerification: true },
        { key: 'orders', label: { ar: 'الطلبات', en: 'Orders' }, icon: 'list', needsVerification: true },
        { key: 'fulfillment', label: { ar: 'التوصيل والاستلام', en: 'Delivery and pickup' }, icon: 'bus', needsVerification: true },
        { key: 'reports', label: { ar: 'التقارير', en: 'Reports' }, icon: 'chart' },
        { key: 'notifications', label: { ar: 'الإشعارات', en: 'Notifications' }, icon: 'bell' },
        { key: 'complaints', label: { ar: 'الشكاوى عليّ', en: 'Complaints' }, icon: 'alert' },
        { key: 'settings', label: { ar: 'الإعدادات', en: 'Settings' }, icon: 'settings' },
      ],
    },
  ],
  ADMIN: [
    {
      title: { ar: 'المراجعة', en: 'Review' },
      items: [
        { key: 'overview', label: { ar: 'نظرة عامة', en: 'Overview' }, icon: 'chart' },
        { key: 'verification', label: { ar: 'مركز التوثيق', en: 'Verification centre' }, icon: 'shield' },
        { key: 'users', label: { ar: 'المستخدمون', en: 'Users' }, icon: 'users' },
        { key: 'complaints', label: { ar: 'الشكاوى والبلاغات', en: 'Complaints' }, icon: 'alert' },
      ],
    },
    {
      title: { ar: 'الخدمات', en: 'Services' },
      items: [
        { key: 'transport', label: { ar: 'المواصلات', en: 'Transportation' }, icon: 'bus' },
        { key: 'housing', label: { ar: 'السكن', en: 'Housing' }, icon: 'home' },
        { key: 'study-spots', label: { ar: 'أماكن المذاكرة', en: 'Study spots' }, icon: 'book' },
        { key: 'restaurants', label: { ar: 'الأنشطة', en: 'Businesses' }, icon: 'store' },
        { key: 'orders', label: { ar: 'الطلبات', en: 'Orders' }, icon: 'list' },
        { key: 'offers', label: { ar: 'العروض', en: 'Offers' }, icon: 'tag' },
      ],
    },
    {
      title: { ar: 'النظام', en: 'System' },
      items: [
        { key: 'content', label: { ar: 'إدارة المحتوى', en: 'Content' }, icon: 'file' },
        { key: 'notifications', label: { ar: 'الإشعارات', en: 'Notifications' }, icon: 'bell' },
        { key: 'reports', label: { ar: 'التقارير', en: 'Reports' }, icon: 'chart' },
        { key: 'settings', label: { ar: 'إعدادات النظام', en: 'System settings' }, icon: 'settings' },
      ],
    },
  ],
};

export const DASHBOARD_TITLE_KEY = {
  STUDENT: 'dash.title.student',
  DRIVER: 'dash.title.driver',
  PROPERTY_OWNER: 'dash.title.property',
  RESTAURANT_OWNER: 'dash.title.restaurant',
  ADMIN: 'dash.title.admin',
} as const;
