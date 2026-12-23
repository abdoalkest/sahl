/**
 * Status machines.
 *
 * The specification (section 15) requires order, ride booking,
 * housing request and payment status to be kept apart. Each machine lives here
 * on its own: its own set of states, its own legal transitions, its own labels.
 * Nothing in this file merges one machine into another.
 *
 * Restaurant orders start from offers. Study spots are discovery only.
 */

export type LocalizedLabel = { ar: string; en: string };

/* ------------------------------------------------------------------ */
/* Account and verification                                            */
/* ------------------------------------------------------------------ */

/** Unified verification states (spec 4.6). */
export const VERIFICATION_STATUSES = [
  'NOT_SUBMITTED',
  'PENDING_REVIEW',
  'UNDER_REVIEW',
  'ADDITIONAL_DOCUMENTS_REQUIRED',
  'VERIFIED',
  'REJECTED',
  'SUSPENDED',
] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const VERIFICATION_LABELS: Record<VerificationStatus, LocalizedLabel> = {
  NOT_SUBMITTED: { ar: 'لم يُقدَّم', en: 'Not submitted' },
  PENDING_REVIEW: { ar: 'بانتظار المراجعة', en: 'Pending review' },
  UNDER_REVIEW: { ar: 'قيد المراجعة', en: 'Under review' },
  ADDITIONAL_DOCUMENTS_REQUIRED: {
    ar: 'مطلوب مستندات إضافية',
    en: 'Additional documents required',
  },
  VERIFIED: { ar: 'موثّق', en: 'Verified' },
  REJECTED: { ar: 'مرفوض', en: 'Rejected' },
  SUSPENDED: { ar: 'موقوف', en: 'Suspended' },
};

export const VERIFICATION_TRANSITIONS: Record<VerificationStatus, readonly VerificationStatus[]> = {
  NOT_SUBMITTED: ['PENDING_REVIEW'],
  PENDING_REVIEW: ['UNDER_REVIEW', 'ADDITIONAL_DOCUMENTS_REQUIRED', 'VERIFIED', 'REJECTED'],
  UNDER_REVIEW: ['ADDITIONAL_DOCUMENTS_REQUIRED', 'VERIFIED', 'REJECTED'],
  ADDITIONAL_DOCUMENTS_REQUIRED: ['PENDING_REVIEW', 'UNDER_REVIEW', 'REJECTED'],
  VERIFIED: ['SUSPENDED'],
  REJECTED: ['PENDING_REVIEW'],
  SUSPENDED: ['VERIFIED'],
};

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const USER_STATUS_LABELS: Record<UserStatus, LocalizedLabel> = {
  ACTIVE: { ar: 'نشط', en: 'Active' },
  SUSPENDED: { ar: 'معلّق', en: 'Suspended' },
  DEACTIVATED: { ar: 'متوقف', en: 'Deactivated' },
};

/* ------------------------------------------------------------------ */
/* Ride booking                                                        */
/* ------------------------------------------------------------------ */

export const RIDE_BOOKING_STATUSES = [
  'REQUESTED',
  'ACCEPTED',
  'REJECTED',
  'CANCELLED_BY_STUDENT',
  'CANCELLED_BY_DRIVER',
  'COMPLETED',
  'NO_SHOW',
] as const;

export type RideBookingStatus = (typeof RIDE_BOOKING_STATUSES)[number];

export const RIDE_BOOKING_LABELS: Record<RideBookingStatus, LocalizedLabel> = {
  REQUESTED: { ar: 'بانتظار موافقة السائق', en: 'Awaiting driver' },
  ACCEPTED: { ar: 'مقبول', en: 'Accepted' },
  REJECTED: { ar: 'مرفوض', en: 'Rejected' },
  CANCELLED_BY_STUDENT: { ar: 'أُلغي بواسطة الطالب', en: 'Cancelled by student' },
  CANCELLED_BY_DRIVER: { ar: 'أُلغي بواسطة السائق', en: 'Cancelled by driver' },
  COMPLETED: { ar: 'مكتمل', en: 'Completed' },
  NO_SHOW: { ar: 'لم يحضر', en: 'No show' },
};

export const RIDE_BOOKING_TRANSITIONS: Record<RideBookingStatus, readonly RideBookingStatus[]> = {
  REQUESTED: ['ACCEPTED', 'REJECTED', 'CANCELLED_BY_STUDENT', 'CANCELLED_BY_DRIVER'],
  ACCEPTED: ['COMPLETED', 'NO_SHOW', 'CANCELLED_BY_STUDENT', 'CANCELLED_BY_DRIVER'],
  REJECTED: [],
  CANCELLED_BY_STUDENT: [],
  CANCELLED_BY_DRIVER: [],
  COMPLETED: [],
  NO_SHOW: [],
};

export const TRIP_STATUSES = ['DRAFT', 'PUBLISHED', 'FULL', 'CANCELLED', 'COMPLETED'] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];

export const TRIP_LABELS: Record<TripStatus, LocalizedLabel> = {
  DRAFT: { ar: 'مسودة', en: 'Draft' },
  PUBLISHED: { ar: 'منشورة', en: 'Published' },
  FULL: { ar: 'مكتملة المقاعد', en: 'Full' },
  CANCELLED: { ar: 'ملغاة', en: 'Cancelled' },
  COMPLETED: { ar: 'مكتملة', en: 'Completed' },
};

export const TRIP_TRANSITIONS: Record<TripStatus, readonly TripStatus[]> = {
  DRAFT: ['PUBLISHED', 'CANCELLED'],
  PUBLISHED: ['FULL', 'COMPLETED', 'CANCELLED'],
  FULL: ['PUBLISHED', 'COMPLETED', 'CANCELLED'],
  CANCELLED: [],
  COMPLETED: [],
};

/* ------------------------------------------------------------------ */
/* Housing                                                             */
/* ------------------------------------------------------------------ */

export const HOUSING_REQUEST_STATUSES = [
  'SUBMITTED',
  'VIEWED',
  'ACCEPTED',
  'DECLINED',
  'WITHDRAWN',
  'COMPLETED',
] as const;

export type HousingRequestStatus = (typeof HOUSING_REQUEST_STATUSES)[number];

export const HOUSING_REQUEST_LABELS: Record<HousingRequestStatus, LocalizedLabel> = {
  SUBMITTED: { ar: 'تم الإرسال', en: 'Submitted' },
  VIEWED: { ar: 'شاهده صاحب السكن', en: 'Viewed by owner' },
  ACCEPTED: { ar: 'مقبول', en: 'Accepted' },
  DECLINED: { ar: 'مرفوض', en: 'Declined' },
  WITHDRAWN: { ar: 'مسحوب', en: 'Withdrawn' },
  COMPLETED: { ar: 'مكتمل', en: 'Completed' },
};

export const HOUSING_REQUEST_TRANSITIONS: Record<
  HousingRequestStatus,
  readonly HousingRequestStatus[]
> = {
  SUBMITTED: ['VIEWED', 'ACCEPTED', 'DECLINED', 'WITHDRAWN'],
  VIEWED: ['ACCEPTED', 'DECLINED', 'WITHDRAWN'],
  ACCEPTED: ['COMPLETED', 'WITHDRAWN'],
  DECLINED: [],
  WITHDRAWN: [],
  COMPLETED: [],
};

export const PROPERTY_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'AVAILABLE',
  'RESERVED',
  'UNAVAILABLE',
  'REJECTED',
  'SUSPENDED',
] as const;

export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const PROPERTY_LABELS: Record<PropertyStatus, LocalizedLabel> = {
  DRAFT: { ar: 'مسودة', en: 'Draft' },
  PENDING_REVIEW: { ar: 'قيد المراجعة', en: 'Pending review' },
  AVAILABLE: { ar: 'متاح', en: 'Available' },
  RESERVED: { ar: 'محجوز', en: 'Reserved' },
  UNAVAILABLE: { ar: 'غير متاح', en: 'Unavailable' },
  REJECTED: { ar: 'مرفوض', en: 'Rejected' },
  SUSPENDED: { ar: 'موقوف', en: 'Suspended' },
};

export const PROPERTY_TRANSITIONS: Record<PropertyStatus, readonly PropertyStatus[]> = {
  DRAFT: ['PENDING_REVIEW'],
  PENDING_REVIEW: ['AVAILABLE', 'REJECTED'],
  AVAILABLE: ['RESERVED', 'UNAVAILABLE', 'SUSPENDED'],
  RESERVED: ['AVAILABLE', 'UNAVAILABLE'],
  UNAVAILABLE: ['AVAILABLE', 'SUSPENDED'],
  REJECTED: ['DRAFT'],
  SUSPENDED: ['AVAILABLE'],
};

/* ------------------------------------------------------------------ */
/* Offers                                                              */
/* ------------------------------------------------------------------ */

export const OFFER_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'EXPIRED',
  'SUSPENDED',
] as const;

export type OfferStatus = (typeof OFFER_STATUSES)[number];

export const OFFER_LABELS: Record<OfferStatus, LocalizedLabel> = {
  DRAFT: { ar: 'مسودة', en: 'Draft' },
  PENDING_APPROVAL: { ar: 'بانتظار اعتماد الإدارة', en: 'Pending approval' },
  APPROVED: { ar: 'معتمد', en: 'Approved' },
  REJECTED: { ar: 'مرفوض', en: 'Rejected' },
  EXPIRED: { ar: 'منتهي', en: 'Expired' },
  SUSPENDED: { ar: 'موقوف', en: 'Suspended' },
};

export const OFFER_TRANSITIONS: Record<OfferStatus, readonly OfferStatus[]> = {
  DRAFT: ['PENDING_APPROVAL'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED'],
  APPROVED: ['EXPIRED', 'SUSPENDED'],
  REJECTED: ['DRAFT'],
  EXPIRED: [],
  SUSPENDED: ['APPROVED'],
};

/* ------------------------------------------------------------------ */
/* Payment (its own machine, never merged with an order or booking)     */
/* ------------------------------------------------------------------ */

export const PAYMENT_STATUSES = [
  'PENDING',
  'AUTHORIZED',
  'PAID',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_LABELS: Record<PaymentStatus, LocalizedLabel> = {
  PENDING: { ar: 'بانتظار الدفع', en: 'Pending' },
  AUTHORIZED: { ar: 'مُصرّح به', en: 'Authorized' },
  PAID: { ar: 'مدفوع', en: 'Paid' },
  FAILED: { ar: 'فشل', en: 'Failed' },
  CANCELLED: { ar: 'ملغي', en: 'Cancelled' },
  REFUNDED: { ar: 'مسترد', en: 'Refunded' },
  PARTIALLY_REFUNDED: { ar: 'مسترد جزئيًا', en: 'Partially refunded' },
};

export const PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  PENDING: ['AUTHORIZED', 'PAID', 'FAILED', 'CANCELLED'],
  AUTHORIZED: ['PAID', 'FAILED', 'CANCELLED'],
  PAID: ['REFUNDED', 'PARTIALLY_REFUNDED'],
  FAILED: ['PENDING'],
  CANCELLED: [],
  REFUNDED: [],
  PARTIALLY_REFUNDED: ['REFUNDED'],
};

export const PAYMENT_METHODS = [
  'CASH_ON_DELIVERY',
  'CASH_ON_PICKUP',
  'ONLINE',
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, LocalizedLabel> = {
  CASH_ON_DELIVERY: { ar: 'الدفع عند التوصيل', en: 'Cash on delivery' },
  CASH_ON_PICKUP: { ar: 'الدفع عند الاستلام', en: 'Cash on pickup' },
  ONLINE: { ar: 'دفع إلكتروني', en: 'Online payment' },
};

/* ------------------------------------------------------------------ */
/* Complaints                                                          */
/* ------------------------------------------------------------------ */

export const COMPLAINT_STATUSES = ['OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED', 'REJECTED'] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

export const COMPLAINT_LABELS: Record<ComplaintStatus, LocalizedLabel> = {
  OPEN: { ar: 'مفتوحة', en: 'Open' },
  IN_REVIEW: { ar: 'قيد المراجعة', en: 'In review' },
  RESOLVED: { ar: 'تم حلها', en: 'Resolved' },
  CLOSED: { ar: 'مغلقة', en: 'Closed' },
  REJECTED: { ar: 'مرفوضة', en: 'Rejected' },
};

/** Badge tone per status, shared by both directions so a status never changes colour by locale. */
export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent';

export const STATUS_TONE: Record<string, StatusTone> = {
  // verification
  NOT_SUBMITTED: 'neutral',
  PENDING_REVIEW: 'warning',
  UNDER_REVIEW: 'info',
  ADDITIONAL_DOCUMENTS_REQUIRED: 'warning',
  VERIFIED: 'success',
  REJECTED: 'danger',
  SUSPENDED: 'danger',
  // users
  ACTIVE: 'success',
  DEACTIVATED: 'neutral',
  // ride bookings
  REQUESTED: 'warning',
  ACCEPTED: 'success',
  CANCELLED_BY_STUDENT: 'neutral',
  CANCELLED_BY_DRIVER: 'neutral',
  COMPLETED: 'success',
  NO_SHOW: 'danger',
  // trips
  DRAFT: 'neutral',
  PUBLISHED: 'info',
  FULL: 'warning',
  CANCELLED: 'danger',
  // housing
  SUBMITTED: 'info',
  VIEWED: 'info',
  DECLINED: 'danger',
  WITHDRAWN: 'neutral',
  // properties
  AVAILABLE: 'success',
  RESERVED: 'warning',
  UNAVAILABLE: 'neutral',
  // offers
  PENDING_APPROVAL: 'warning',
  APPROVED: 'success',
  EXPIRED: 'neutral',
  // payments
  PENDING: 'warning',
  AUTHORIZED: 'info',
  PAID: 'success',
  FAILED: 'danger',
  REFUNDED: 'info',
  PARTIALLY_REFUNDED: 'info',
  // orders
  NEW: 'warning',
  PREPARING: 'info',
  READY: 'info',
  OUT_FOR_DELIVERY: 'info',
  // complaints
  OPEN: 'warning',
  IN_REVIEW: 'info',
  RESOLVED: 'success',
  CLOSED: 'neutral',
};

/* ------------------------------------------------------------------ */
/* Restaurant orders (from an offer, never from a menu)                */
/* ------------------------------------------------------------------ */

export const ORDER_STATUSES = [
  'NEW',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
  'COMPLETED',
  'CANCELLED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_LABELS: Record<OrderStatus, LocalizedLabel> = {
  NEW: { ar: 'طلب جديد', en: 'New' },
  ACCEPTED: { ar: 'تم القبول', en: 'Accepted' },
  PREPARING: { ar: 'قيد التجهيز', en: 'Preparing' },
  READY: { ar: 'جاهز', en: 'Ready' },
  OUT_FOR_DELIVERY: { ar: 'في الطريق', en: 'Out for delivery' },
  COMPLETED: { ar: 'مكتمل', en: 'Completed' },
  CANCELLED: { ar: 'ملغي', en: 'Cancelled' },
};

/**
 * OUT_FOR_DELIVERY exists for delivery orders only; a pickup order moves from
 * READY to COMPLETED. The API enforces that rule when it advances the order.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  NEW: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const FULFILLMENT_TYPES = ['PICKUP', 'DELIVERY'] as const;
export type FulfillmentType = (typeof FULFILLMENT_TYPES)[number];

export const FULFILLMENT_LABELS: Record<FulfillmentType, LocalizedLabel> = {
  PICKUP: { ar: 'استلام من المكان', en: 'Pickup' },
  DELIVERY: { ar: 'توصيل', en: 'Delivery' },
};
