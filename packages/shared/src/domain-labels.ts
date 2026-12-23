/** Labels for the domain enums a student sees on a card or a detail page. */
export type Label = { ar: string; en: string };

export const PROPERTY_TYPE_LABELS: Record<string, Label> = {
  FULL_APARTMENT: { ar: 'شقة كاملة', en: 'Full apartment' },
  ROOM: { ar: 'غرفة', en: 'Room' },
  SHARED_HOUSING: { ar: 'سكن مشترك', en: 'Shared housing' },
};

export const FURNISHING_LABELS: Record<string, Label> = {
  FURNISHED: { ar: 'مفروش', en: 'Furnished' },
  SEMI_FURNISHED: { ar: 'نصف مفروش', en: 'Semi-furnished' },
  UNFURNISHED: { ar: 'غير مفروش', en: 'Unfurnished' },
};

export const STUDY_SPOT_CATEGORY_LABELS: Record<string, Label> = {
  LIBRARY: { ar: 'مكتبة', en: 'Library' },
  QUIET_CAFE: { ar: 'كافيه هادي', en: 'Quiet cafe' },
  COWORKING: { ar: 'مساحة عمل مشتركة', en: 'Coworking' },
  STUDY_SPACE: { ar: 'مكان مخصص للمذاكرة', en: 'Study space' },
};

export const STUDY_SPOT_STATUS_LABELS: Record<string, Label> = {
  DRAFT: { ar: 'مسودة', en: 'Draft' },
  PUBLISHED: { ar: 'منشور', en: 'Published' },
  SUSPENDED: { ar: 'موقوف', en: 'Suspended' },
};

export const DAY_LABELS: Record<string, Label> = {
  SUNDAY: { ar: 'الأحد', en: 'Sunday' },
  MONDAY: { ar: 'الاثنين', en: 'Monday' },
  TUESDAY: { ar: 'الثلاثاء', en: 'Tuesday' },
  WEDNESDAY: { ar: 'الأربعاء', en: 'Wednesday' },
  THURSDAY: { ar: 'الخميس', en: 'Thursday' },
  FRIDAY: { ar: 'الجمعة', en: 'Friday' },
  SATURDAY: { ar: 'السبت', en: 'Saturday' },
};
