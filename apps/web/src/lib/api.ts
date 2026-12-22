import type { ApiError, ApiResult, CatalogRecord, PublicHome } from '@sahl/shared';

/**
 * One place that talks to the API. It never falls back to bundled sample data:
 * a failure is a failure, and the UI shows its error state.
 */
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

export class ApiRequestError extends Error {
  readonly code: ApiError['code'] | 'NETWORK';
  readonly status: number;
  readonly requestId?: string;

  constructor(code: ApiError['code'] | 'NETWORK', message: string, status = 0, requestId?: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}


/**
 * The write token. The API hands it out in a cookie the page can read, and every
 * write has to echo it in a header; a cross-site page can send the cookie but
 * cannot read it.
 */
function csrfToken(): string {
  if (typeof document === 'undefined') return '';
  const match = /(?:^|;\s*)sahl_csrf=([^;]*)/.exec(document.cookie);
  return match?.[1] ? decodeURIComponent(match[1]) : '';
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * One key per attempt, so the server can tell a retry from a second order. The
 * server used to key on the body when this header was missing, which meant a
 * student ordering the same meal twice silently got the first order back, and
 * one who cancelled and re-ordered was handed the cancelled order (review,
 * 21 Dec 2026). A new attempt means a new key; a retry of the same attempt
 * reuses the key the caller passed in.
 */
function newIdempotencyKey(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function catalogRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    const method = (init?.method ?? 'GET').toUpperCase();
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      credentials: 'include',
      headers: {
        accept: 'application/json',
        ...(WRITE_METHODS.has(method) ? { 'x-csrf-token': csrfToken(), 'idempotency-key': newIdempotencyKey() } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiRequestError('NETWORK', 'The API is not reachable.');
  }

  let body: ApiResult<T> | null = null;
  try {
    body = (await response.json()) as ApiResult<T>;
  } catch {
    body = null;
  }

  if (!response.ok || !body || body.ok === false) {
    const error = body && body.ok === false ? body.error : null;
    throw new ApiRequestError(
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? `Request failed with status ${response.status}`,
      response.status,
      error?.requestId,
    );
  }

  return body.data;
}

/**
 * An image goes up as the raw body, with its own media type declared, so the
 * API can check the bytes against the type before it keeps anything.
 */
export async function uploadImage(file: File, kind: 'PROPERTY' | 'RESTAURANT' | 'OFFER'): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/provider/images?kind=${kind}`, {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json', 'content-type': file.type, 'x-csrf-token': csrfToken() },
      body: file,
    });
  } catch {
    throw new ApiRequestError('NETWORK', 'The API is not reachable.');
  }
  const body = (await response.json().catch(() => null)) as ApiResult<{ image: { url: string } }> | null;
  if (!response.ok || !body || body.ok === false) {
    const error = body && body.ok === false ? body.error : null;
    throw new ApiRequestError(
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? `Upload failed with status ${response.status}`,
      response.status,
      error?.requestId,
    );
  }
  return body.data.image.url;
}

export type VerificationDocumentView = {
  id: string;
  type: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  reviewNote: string | null;
  uploadedAt: string;
};

export type VerificationRequestView = {
  id: string;
  role: string;
  status: string;
  submittedAt: string;
  decidedAt: string | null;
  decisionReason: string | null;
  required: string[];
  documents: VerificationDocumentView[];
};

export type AdminQueueRow = {
  id: string;
  status: string;
  role: string;
  submittedAt: string;
  waitingOn: 'ADMIN' | 'APPLICANT' | null;
  applicant: { id: string; fullName: string; email: string; phone: string; role: string };
  documents: Array<{ id: string; type: string; status: string; mimeType: string; sizeBytes: number }>;
};

export type StudentDashboard = {
  account: {
    fullName: string;
    email: string;
    phone: string;
    memberSince: string;
    emailVerified: boolean;
    phoneVerified: boolean;
    university: string | null;
    faculty: string | null;
    academicYear: string | null;
  };
  counts: { bookings: number; housing: number; orders: number; unread: number; favorites: number };
  bookings: Array<{
    id: string;
    reference: string;
    origin: string;
    destination: string;
    departAt: string;
    driverName: string;
    driverNameEn?: string | null;
    seats: number;
    totalAmount: string | null;
    status: string;
    reason: string | null;
  }>;
  housing: Array<{
    id: string;
    reference: string;
    title: string;
    area: string;
    city: string;
    monthlyRent: string | null;
    imageUrl: string | null;
    status: string;
    reason: string | null;
    createdAt: string;
  }>;
  orders: Array<{
    id: string;
    reference: string;
    business: string;
    total: string | null;
    currency: string;
    status: string;
    paymentStatus: string | null;
    itemCount: number;
    createdAt: string;
  }>;
  spend: { total: string | null; bookings: string | null; orders: string | null };
  notifications: Array<{
    id: string;
    titleAr: string;
    titleEn: string;
    bodyAr: string;
    bodyEn: string;
    createdAt: string;
    read: boolean;
  }>;
};

export type DriverDashboard = {
  driver: {
    fullName: string;
    phone: string;
    verificationStatus: string;
    vehicle: { make: string; model: string; plateNumber: string; seats: number; status: string } | null;
  };
  counts: { waiting: number; upcoming: number; seats: number; earnings: string | null };
  requests: Array<{
    id: string;
    reference: string;
    student: string;
    origin: string;
    destination: string;
    departAt: string;
    seats: number;
    totalAmount: string | null;
    note: string | null;
    status: string;
    createdAt: string;
  }>;
  accepted: Array<{
    id: string;
    reference: string;
    student: string;
    phone: string;
    origin: string;
    destination: string;
    departAt: string;
    seats: number;
    totalAmount: string | null;
  }>;
  rides: Array<{
    id: string;
    origin: string;
    destination: string;
    departAt: string;
    seatsBooked: number;
    seatsTotal: number;
    seatPrice: string | null;
    status: string;
  }>;
};

export type PropertyDashboard = {
  owner: { fullName: string; verificationStatus: string };
  counts: { waiting: number; published: number; inReview: number; monthlyValue: string | null };
  requests: Array<{
    id: string;
    reference: string;
    student: string;
    property: string;
    area: string;
    city: string;
    monthlyRent: string | null;
    message: string | null;
    moveIn: string | null;
    createdAt: string;
    status: string;
  }>;
  properties: Array<{
    id: string;
    title: string;
    area: string;
    published: boolean;
    description: string;
    addressLine: string;
    propertyType: string;
    rooms: number;
    bathrooms: number;
    furnishing: string;
    amenities: string[];
    nearUniversity: boolean;
    images: Array<{ id: string; url: string; alt: string | null }>;
    city: string;
    monthlyRent: string | null;
    status: string;
    requests: number;
    createdAt: string;
  }>;
};

export type RestaurantDashboard = {
  business: { name: string | null; area: string | null; verificationStatus: string; active: boolean };
  counts: { waiting: number; inProgress: number; approvedOffers: number; sales: string | null; reservations?: number };
  reservations?: Array<{ id: string; reference: string; student: string; startsAt: string; partySize: number; status: string; table: string | null; note: string | null }>;
  tables?: Array<{ id: string; label: string; seats: number; isActive: boolean }>;
  orders: Array<{
    id: string;
    reference: string;
    student: string;
    itemCount: number;
    total: string | null;
    subtotal: string | null;
    deliveryFee: string | null;
    status: string;
    fulfillmentType: string;
    createdAt: string;
    updatedAt: string;
    estimatedReadyAt: string | null;
    note: string | null;
    firstItem: string | null;
    items: Array<{ id: string; title: string; quantity: number; unitPrice: string | null; lineTotal: string | null; note: string | null }>;
  }>;
  offers: Array<{
    id: string;
    title: string;
    description: string;
    price: string | null;
    status: string;
    quantityAvailable: number | null;
    pickupEnabled: boolean;
    deliveryEnabled: boolean;
    preparationMinutes: number | null;
    startsAt: string;
    endsAt: string;
  }>;
};

export type AdminOverview = {
  queue: Array<{
    id: string;
    role: string;
    status: string;
    applicant: string;
    phone: string | null;
    submittedAt: string;
    documents: Array<{ type: string; status: string }>;
  }>;
  verification: Array<{ status: string; count: number }>;
  totals: {
    accounts: number;
    students: number;
    drivers: number;
    owners: number;
    restaurants: number;
    activeRestaurants: number;
    offers: number;
    pendingOffers: number;
    trips: number;
    bookings: number;
    properties: number;
    housingRequests: number;
    orders: number;
    newOrders: number;
    openComplaints: number;
  };
};

export type AdminOptionRow = {
  id: string;
  kind: 'CAR' | 'HOUSING' | 'PLACE';
  note: string;
  placeName: string | null;
  area: string | null;
  status: 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  decisionReason: string | null;
  createdAt: string;
  student: { id: string; name: string; email: string; phone: string };
};

export type AdminEscalation = {
  id: string;
  title: string | null;
  escalatedAt: string | null;
  handledBy: string | null;
  student: { id: string; name: string; email: string } | null;
  recent: Array<{ role: string; content: string; createdAt: string }>;
};

export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  status: string;
  avatarUrl: string | null;
  suspendedReason: string | null;
  createdAt: string;
};

export type AdminReviewRow = {
  id: string;
  targetType: string;
  targetId: string;
  rating: number;
  comment: string | null;
  status: string;
  author: string;
  createdAt: string;
};

export type StudentOptionRow = {
  id: string;
  kind: 'CAR' | 'HOUSING' | 'PLACE';
  note: string;
  placeName: string | null;
  area: string | null;
  status: 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  decisionReason: string | null;
  decidedAt: string | null;
  createdAt: string;
};

export type ComplaintRow = {
  id: string;
  reference: string;
  targetType: string;
  targetId: string | null;
  category: string;
  description: string;
  status: string;
  resolution: string | null;
  resolvedAt: string | null;
  createdAt: string;
};

export type AdminComplaintRow = ComplaintRow & {
  reporter: { fullName: string; email: string; phone: string; role: string };
  hasAudio: boolean;
  audioSeconds: number | null;
  audioTranscript: string | null;
};

export type SearchGroup = { service: string; items: CatalogRecord[] };
export type SearchAnswer = { query: string; groups: SearchGroup[] };

export type ActivityBooking = { id: string; reference: string; status: string; seats: number; totalAmount: string; createdAt: string; origin: string; destination: string; departAt: string; driverName: string; vehicle: string };
export type ActivityRequest = { id: string; reference: string; status: string; createdAt: string; preferredMoveIn: string | null; propertyId: string; title: string; area: string; monthlyRent: string; image: string | null };
export type ActivityOrder = { id: string; reference: string; status: string; fulfillmentType: string; total: string; createdAt: string; restaurant: string; items: { title: string; quantity: number; lineTotal: string }[] };
export type Activity = { bookings: ActivityBooking[]; requests: ActivityRequest[]; orders: ActivityOrder[] };
export type NotificationRow = { id: string; type: string; titleAr: string; titleEn: string; bodyAr: string; bodyEn: string; readAt: string | null; createdAt: string };
export type MyProfile = { id: string; fullName: string; email: string; phone: string; role: string; preferredLocale: 'AR' | 'EN'; emailVerified: boolean; phoneVerified: boolean; createdAt: string };

const patchJson = <T>(path: string, body?: unknown) =>
  catalogRequest<T>(path, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });

const postJson = <T>(path: string, body?: unknown, idempotencyKey?: string) =>
  catalogRequest<T>(path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });

/**
 * A key for one attempt, kept across its retries.
 *
 * The header was generated inside every request, so pressing "order" again after
 * a dropped connection was a second order and the replay protection never saw a
 * repeat. A screen keeps one key for the attempt it is making, sends it again if
 * the call fails, and drops it once the call succeeds — which is exactly what the
 * API means by a replay.
 */
export function newAttemptKey(): string {
  return newIdempotencyKey();
}


export type VehicleRow = {
  id: string;
  make: string;
  model: string;
  year: number | null;
  plateNumber: string;
  color: string | null;
  seats: number;
  status: string;
  trips: number;
};

export type VehicleInput = {
  make: string;
  model: string;
  year?: number | null;
  plateNumber: string;
  color?: string | null;
  seats: number;
};


export type FinanceReport = {
  from: string;
  to: string;
  orders: {
    completed: number;
    cancelled: number;
    counted: number;
    value: string;
    byStatus: { status: string; orders: number; value: string; counted: boolean }[];
  };
  platform: { currency: string; feesOwed: string; feesAreEstimate: boolean; redeemedCodes: number; issuedCodes: number };
};


export type StudySpotRow = {
  id: string;
  name: string;
  nameEn: string | null;
  category: string;
  area: string;
  addressLine: string;
  priceFrom: string | null;
  priceNote: string | null;
  amenities: string[];
  images: string[];
  status: string;
};

export type StudySpotInput = {
  name: string;
  nameEn?: string | null;
  category: string;
  description?: string | null;
  area: string;
  addressLine: string;
  priceFrom?: string | null;
  priceNote?: string | null;
  amenities?: string[];
  images?: string[];
};

export const api = {
  bookRide: (body: { tripId: string; seats: number; note?: string }, attemptKey?: string) =>
    postJson<{ booking: { id: string; reference: string; status: string; seats: number; totalAmount: string } }>('/me/ride-bookings', body, attemptKey),
  studySpots: () => catalogRequest<{ spots: StudySpotRow[] }>('/provider/study-spots'),
  addStudySpot: (body: StudySpotInput) => postJson<{ spot: StudySpotRow }>('/provider/study-spots', body),
  updateStudySpot: (id: string, body: Partial<StudySpotInput>) =>
    patchJson<{ spot: StudySpotRow }>(`/provider/study-spots/${id}`, body),
  finance: (from: string, to: string) =>
    catalogRequest<{ report: FinanceReport }>(`/admin/reports/finance?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  vehicles: () => catalogRequest<{ vehicles: VehicleRow[] }>('/provider/vehicles'),
  addVehicle: (body: VehicleInput) => postJson<{ vehicle: VehicleRow }>('/provider/vehicles', body),
  updateVehicle: (id: string, body: Partial<VehicleInput>) => patchJson<{ vehicle: VehicleRow }>(`/provider/vehicles/${id}`, body),
  cancelRide: (id: string) => postJson<{ booking: { id: string; status: string } }>(`/me/ride-bookings/${id}/cancel`),
  requestHousing: (body: { propertyId: string; kind?: 'RENT' | 'VIEWING'; viewingAt?: string; message?: string; contactPhone: string; preferredMoveIn?: string }, attemptKey?: string) =>
    postJson<{ request: { id: string; reference: string; status: string } }>('/me/housing-requests', body, attemptKey),
  housingThreadStart: (body: { propertyId: string; body: string }) =>
    postJson<{ thread: { id: string } }>('/me/housing-threads', body),
  housingThreads: () => catalogRequest<{ threads: Array<{ id: string; property: { id: string; title: string }; with: { name: string } }> }>('/me/housing-threads'),
  housingThread: (id: string) =>
    catalogRequest<{ thread: { id: string; with: { name: string } }; messages: Array<{ id: string; mine: boolean; body: string; createdAt: string }> }>(`/me/housing-threads/${id}`),
  housingThreadSend: (id: string, body: string) =>
    postJson<{ message: { id: string } }>(`/me/housing-threads/${id}/messages`, { body }),
  withdrawHousing: (id: string) => postJson<{ request: { id: string; status: string } }>(`/me/housing-requests/${id}/withdraw`),
  orderFood: (body: {
    offerId: string;
    quantity: number;
    fulfillmentType: 'PICKUP' | 'DELIVERY';
    note?: string;
    address?: { line1: string; area: string; city: string; notes?: string; phone: string };
  }, attemptKey?: string) =>
    postJson<{ order: { id: string; reference: string; status: string; subtotal: string; deliveryFee: string; total: string } }>('/me/orders', body, attemptKey),
  cancelOrder: (id: string) => postJson<{ order: { id: string; status: string } }>(`/me/orders/${id}/cancel`),
  reserveTable: (body: { restaurantId: string; startsAt: string; partySize: number; contactPhone: string; note?: string }, attemptKey?: string) =>
    postJson<{ reservation: { id: string; reference: string; status: string; startsAt: string; partySize: number; table: string | null } }>('/me/reservations', body, attemptKey),
  myReservations: () =>
    catalogRequest<{ reservations: { id: string; reference: string; status: string; startsAt: string; partySize: number; table: string | null; restaurant: string; area: string }[] }>('/me/reservations'),
  cancelReservation: (id: string) => postJson<{ reservation: { id: string; status: string } }>(`/me/reservations/${id}/cancel`),
  activity: () => catalogRequest<Activity>('/me/activity'),
  favorites: () =>
    catalogRequest<{
      favorites: Array<{
        id: string;
        targetType: 'PROPERTY' | 'TRIP' | 'STUDY_SPOT' | 'OFFER' | 'RESTAURANT';
        targetId: string;
        title: string | null;
        subtitle: string | null;
        price: string | null;
        imageUrl: string | null;
        available: boolean;
      }>;
    }>('/me/favorites'),
  writeReview: (targetType: string, targetId: string, rating: number, comment?: string) =>
    catalogRequest<{ review: { id: string; rating: number } }>('/me/reviews', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(comment ? { targetType, targetId, rating, comment } : { targetType, targetId, rating }),
    }),
  saveFavorite: (targetType: string, targetId: string) =>
    catalogRequest<{ saved: boolean }>('/me/favorites', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetType, targetId }),
    }),
  removeFavorite: (targetType: string, targetId: string) =>
    catalogRequest<{ removed: number }>(`/me/favorites/${targetType}/${targetId}`, { method: 'DELETE' }),
  notifications: () => catalogRequest<{ unread: number; notifications: NotificationRow[] }>('/me/notifications'),
  markRead: (body: { id?: string; all?: boolean }) => postJson<{ marked: number }>('/me/notifications/read', body),
  profile: () => catalogRequest<{ profile: MyProfile }>('/me/profile'),
  updateProfile: (body: { fullName?: string; preferredLocale?: 'AR' | 'EN' }) =>
    catalogRequest<{ profile: { id: string; fullName: string; preferredLocale: string } }>('/me/profile', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),

  search: (query: string, locale: string) =>
    catalogRequest<SearchAnswer>(`/public/search?q=${encodeURIComponent(query)}&locale=${locale}`),

  propertyDashboard: () => catalogRequest<PropertyDashboard>('/provider/dashboard/property'),

  decideHousingRequest: (requestId: string, decision: 'ACCEPT' | 'DECLINE') =>
    catalogRequest<{ request: { id: string; reference: string; status: string } }>(
      `/provider/housing-requests/${requestId}/decision`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision }),
      },
    ),

  editProperty: (
    propertyId: string,
    body: Record<string, unknown>,
  ) =>
    catalogRequest<{ property: { id: string; title: string; monthlyRent: string; status: string } }>(
      `/provider/properties/${propertyId}`,
      { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    ),

  setPropertyVisibility: (propertyId: string, visible: boolean) =>
    catalogRequest<{ property: { id: string; status: string } }>(`/provider/properties/${propertyId}/visibility`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visible }),
    }),

  setPropertyImages: (propertyId: string, images: Array<{ url: string; alt?: string }>) =>
    catalogRequest<{ images: Array<{ id: string; url: string; alt: string | null; position: number }> }>(
      `/provider/properties/${propertyId}/images`,
      { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ images }) },
    ),

  /** The shops this owner holds, so a desk can switch between them. */
  providerRestaurants: () =>
    catalogRequest<{ restaurants: Array<{ id: string; name: string; logoUrl: string | null; verificationStatus: string; isActive: boolean }> }>(
      '/provider/restaurants',
    ),
  restaurantDashboard: (restaurantId?: string | null) =>
    catalogRequest<RestaurantDashboard>(
      restaurantId ? `/provider/dashboard/restaurant?restaurantId=${encodeURIComponent(restaurantId)}` : '/provider/dashboard/restaurant',
    ),

  decideReservation: (id: string, decision: 'ACCEPT' | 'DECLINE' | 'SEAT' | 'COMPLETE' | 'NO_SHOW') =>
    catalogRequest<{ reservation: { id: string; reference: string; status: string } }>(`/provider/reservations/${id}/decision`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision }),
    }),

  advanceOrder: (orderId: string, status: 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED' | 'CANCELLED') =>
    catalogRequest<{ order: { id: string; reference: string; status: string } }>(`/provider/orders/${orderId}/status`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status }),
    }),

  acceptOrder: (orderId: string) =>
    catalogRequest<{ order: { id: string; reference: string; status: string } }>(
      `/provider/orders/${orderId}/accept`,
      { method: 'POST' },
    ),

  adminOverview: () => catalogRequest<AdminOverview>('/admin/overview'),
  pendingPhones: () =>
    catalogRequest<{
      users: {
        id: string;
        fullName: string;
        email: string;
        phone: string;
        role: string;
        emailVerified: boolean;
        createdAt: string;
      }[];
    }>('/admin/phones'),
  verifyPhone: (userId: string) =>
    catalogRequest<{ user: { id: string; phone: string; phoneVerified: boolean }; verifiedAt?: string }>(
      `/admin/phones/${userId}/verify`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    ),
  driverDashboard: () => catalogRequest<DriverDashboard>('/provider/dashboard'),
  createTrip: (body: {
    originLabel: string;
    destinationLabel: string;
    departAt: string;
    seatsTotal: number;
    seatPrice: string;
    description?: string;
  }) =>
    catalogRequest<{ trip: { id: string; status: string } }>('/provider/trips', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  publishTrip: (tripId: string) =>
    catalogRequest<{ trip: { id: string; status: string } }>(`/provider/trips/${tripId}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),

  decideBooking: (
    bookingId: string,
    decision: 'ACCEPT' | 'REJECT' | 'COMPLETE' | 'NO_SHOW' | 'CANCEL',
    reason?: string,
  ) =>
    catalogRequest<{ booking: { id: string; reference: string; status: string } }>(
      `/provider/bookings/${bookingId}/decision`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(reason ? { decision, reason } : { decision }),
      },
    ),

  studentDashboard: () => catalogRequest<StudentDashboard>('/me/dashboard'),

  publicHome: () => catalogRequest<PublicHome>('/public/home'),

  verificationMine: () =>
    catalogRequest<{ request: VerificationRequestView | null; verifiable: boolean }>('/verification/mine'),

  openVerification: () =>
    catalogRequest<{ request: VerificationRequestView }>('/verification/requests', { method: 'POST' }),

  uploadVerificationDocument: (requestId: string, type: string, file: File) =>
    catalogRequest<{ document: VerificationDocumentView }>(
      `/verification/requests/${requestId}/documents/${type}`,
      {
        method: 'PUT',
        headers: { 'content-type': file.type },
        body: file,
      },
    ),

  submitVerification: (requestId: string) =>
    catalogRequest<{ request: VerificationRequestView }>(`/verification/requests/${requestId}/submit`, {
      method: 'POST',
    }),

  documentUrl: (documentId: string) => `${BASE_URL}/verification/documents/${documentId}`,

  adminQueue: (status = 'PENDING_REVIEW') =>
    catalogRequest<{ queue: AdminQueueRow[] }>(`/admin/verifications?status=${encodeURIComponent(status)}`),

  adminDecision: (
    requestId: string,
    body: { decision: 'APPROVE' | 'REJECT' | 'REQUEST_DOCUMENTS'; reason?: string; notes?: string },
  ) =>
    catalogRequest<{ request: VerificationRequestView }>(`/admin/verifications/${requestId}/decision`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  myOptions: () => catalogRequest<{ requests: StudentOptionRow[] }>('/me/options'),
  askOption: (body: { kind: 'CAR' | 'HOUSING' | 'PLACE'; note: string; placeName?: string; area?: string }) =>
    postJson<{ request: StudentOptionRow }>('/me/options', body),
  myComplaints: () => catalogRequest<{ complaints: ComplaintRow[] }>('/me/complaints'),
  fileComplaint: (body: {
    targetType: 'TRIP' | 'PROPERTY' | 'RESTAURANT' | 'OFFER' | 'USER' | 'OTHER';
    targetId?: string;
    category: 'ORDER' | 'RIDE' | 'HOUSING' | 'RESERVATION' | 'ACCOUNT' | 'PAYMENT' | 'OTHER';
    description: string;
  }) => postJson<{ complaint: { id: string; reference: string; status: string; createdAt: string } }>('/me/complaints', body),
  /** A voice note goes up as the file itself, with its length measured in the browser. */
  sendComplaintAudio: async (complaintId: string, blob: Blob, seconds: number) => {
    const response = await fetch(`${BASE_URL}/me/complaints/${complaintId}/audio`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'content-type': blob.type || 'audio/webm',
        'x-audio-seconds': String(Math.round(seconds)),
        'x-csrf-token': csrfToken(),
      },
      body: blob,
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new ApiRequestError(
        body?.error?.code ?? 'UNKNOWN',
        body?.error?.message ?? 'The voice note did not upload.',
        response.status,
        body?.error?.requestId,
      );
    }
    return body?.data as { audio: { mimeType: string; bytes: number; seconds: number | null } };
  },
  /* The desk's other hands: the options queue, the escalated conversations,
     people, the recordings on complaints, and reviews that break the rules. */
  adminOptions: (status = 'SUBMITTED') =>
    catalogRequest<{ requests: AdminOptionRow[] }>(`/admin/options?status=${encodeURIComponent(status)}`),
  decideOption: (id: string, decision: 'APPROVED' | 'REJECTED', reason: string) =>
    postJson<{ request: { id: string; status: string } }>(`/admin/options/${id}/decision`, { decision, reason }),
  adminEscalations: () =>
    catalogRequest<{ conversations: AdminEscalation[] }>('/admin/ai/escalations'),
  replyEscalation: (id: string, body: string, close: boolean) =>
    postJson<{ conversation: { id: string; needsHuman: boolean } }>(`/admin/ai/escalations/${id}/reply`, { body, close }),
  adminUsers: (query: { q?: string; role?: string; status?: string }) => {
    const params = new URLSearchParams();
    if (query.q) params.set('q', query.q);
    if (query.role) params.set('role', query.role);
    if (query.status) params.set('status', query.status);
    return catalogRequest<{ users: AdminUserRow[] }>(`/admin/users?${params.toString()}`);
  },
  suspendUser: (id: string, reason: string) =>
    postJson<{ user: AdminUserRow }>(`/admin/users/${id}/suspend`, { reason }),
  reactivateUser: (id: string) => postJson<{ user: AdminUserRow }>(`/admin/users/${id}/reactivate`, {}),
  changeUserRole: (id: string, role: string) => postJson<{ user: AdminUserRow }>(`/admin/users/${id}/role`, { role }),
  /** The recording as bytes: an <audio> tag cannot carry the session cross-origin. */
  complaintAudio: async (id: string) => {
    const response = await fetch(`${BASE_URL}/admin/complaints/${id}/audio`, { credentials: 'include' });
    if (!response.ok) throw new ApiRequestError('NOT_FOUND', 'That recording could not be read.', response.status);
    return response.blob();
  },
  setComplaintTranscript: (id: string, transcript: string) =>
    postJson<{ complaint: { id: string; transcript: string } }>(`/admin/complaints/${id}/transcript`, { transcript }),
  adminReviews: (status = 'ALL') =>
    catalogRequest<{ reviews: AdminReviewRow[] }>(`/admin/reviews?status=${encodeURIComponent(status)}`),
  setReviewStatus: (id: string, status: 'PUBLISHED' | 'HIDDEN') =>
    postJson<{ review: { id: string; status: string } }>(`/admin/reviews/${id}/status`, { status }),
  adminComplaints: (status = 'OPEN') =>
    catalogRequest<{ complaints: AdminComplaintRow[]; counts: Array<{ status: string; count: number }> }>(
      `/admin/complaints?status=${encodeURIComponent(status)}`,
    ),
  decideComplaint: (complaintId: string, body: { decision: 'IN_REVIEW' | 'RESOLVED' | 'REJECTED' | 'CLOSED'; resolution?: string }) =>
    postJson<{ complaint: { id: string; reference: string; status: string; resolution: string | null; resolvedAt: string | null } }>(
      `/admin/complaints/${complaintId}/decision`,
      body,
    ),
};

