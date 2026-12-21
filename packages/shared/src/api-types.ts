/**
 * Wire types shared by the API and the web app.
 *
 * Money crosses the wire as a decimal string ("1250.00") and never as a float,
 * so no amount can pick up binary rounding on its way to a screen.
 */
export type Money = string;

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'PHONE_PENDING'
  | 'CONFLICT'
  | 'VERIFICATION_REQUIRED'
  | 'VERIFICATION_PENDING'
  | 'PROFILE_PHOTO_MISSING'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'DATABASE_NOT_CONFIGURED'
  | 'DATABASE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export type ApiError = {
  code: ApiErrorCode;
  message: string;
  requestId: string;
  details?: unknown;
};

export type ApiFailure = { ok: false; error: ApiError };
export type ApiSuccess<T> = { ok: true; data: T };
export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

export type OfferCard = {
  id: string;
  title: string;
  providerName: string;
  businessType: string;
  discountLabel: string | null;
  price: Money | null;
  /** What the same thing cost before the discount, computed on the server. */
  priceBefore: Money | null;
  imageUrl: string | null;
  endsAt: string | null;
};

export type StudySpotCard = {
  id: string;
  name: string;
  nameEn?: string | null;
  category: string;
  area: string | null;
  priceFrom: Money | null;
  imageUrl: string | null;
};

export type TripCard = {
  id: string;
  originLabel: string;
  destinationLabel: string;
  departAt: string;
  seatsAvailable: number;
  seatPrice: Money;
  driverName: string;
  driverNameEn?: string | null;
  vehicleLabel: string | null;
};

export type PropertyCard = {
  id: string;
  title: string;
  titleEn?: string | null;
  area: string | null;
  monthlyRent: Money;
  rooms: number;
  propertyType: string;
  furnishing: string;
  imageUrl: string | null;
};

export type PublicHome = {
  /** True only when the API answered from the live database. */
  live: true;
  generatedAt: string;
  collections: {
    offers: OfferCard[];
    studySpots: StudySpotCard[];
    trips: TripCard[];
    properties: PropertyCard[];
  };
};

export type LivenessReport = {
  status: 'ok';
  service: string;
  version: string;
  uptimeSeconds: number;
  time: string;
};

export type HealthReport = {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  uptimeSeconds: number;
  database: 'connected' | 'unavailable' | 'not_configured';
  time: string;
};

import type { Role } from './roles.js';

export type CatalogRecord = {
  id: string;
  title: string;
  titleEn?: string | null;
  description?: string | null;
  descriptionEn?: string | null;
  area?: string | null;
  images: string[];
  price?: Money | null;
  provider?: string | null;
  /** The provider's own English name, when it has given one. */
  providerEn?: string | null;
  kind: string;
  hours?: Array<{day: string; opensMinute: number; closesMinute: number; isClosed: boolean}>;
  features?: string[];
  coordinates?: [string, string];
  rating?: { average: number; count: number };
  extras: Record<string, string | number | boolean | null>;
};
export type CatalogResults = { items: CatalogRecord[]; hasMore: boolean; page: number };

/** The signed-in account, as the API describes it to its own client. */
export type SessionUser = {
  id: string;
  email: string;
  phone: string;
  fullName: string;
  role: Role;
  status: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  preferredLocale: 'AR' | 'EN';
  emailVerified: boolean;
  phoneVerified: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  /** Provider areas a student may open because the desk approved his request. */
  providerRoles?: Array<'DRIVER' | 'PROPERTY_OWNER'>;
};

export type AuthSession = {
  id: string;
  createdAt: string;
  expiresAt: string;
  ipAddress: string | null;
  userAgent: string | null;
  current: boolean;
};

export type AuthMe = {
  user: SessionUser;
  /** Set when an admin is looking at the platform as another role. */
  preview?: Role | null;
  profile: Record<string, string | null> | null;
  business: { id: string; name: string; verificationStatus: string } | null;
  verification: { role: Role; status: string; submittedAt: string | null; decisionReason: string | null } | null;
  sessions: AuthSession[];
};

export type AuthResult = {
  user: SessionUser;
  /** Only ever present outside production, where no mail or SMS provider is wired yet. */
  devCodes?: { email?: string; phone?: string };
};
