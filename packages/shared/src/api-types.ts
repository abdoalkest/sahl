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
  imageUrl: string | null;
  endsAt: string | null;
};

export type StudySpotCard = {
  id: string;
  name: string;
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
  vehicleLabel: string | null;
};

export type PropertyCard = {
  id: string;
  title: string;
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

export type HealthReport = {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  uptimeSeconds: number;
  database: 'connected' | 'unavailable' | 'not_configured';
  time: string;
};
