import type { ApiError, ApiResult, CatalogRecord, PublicHome } from '@sahl/shared';
import { askMfaCode, hasMfaAsker } from './mfaPrompt';
import { isStillProcessing, keyFor, RETRY_DELAY_MS, RETRY_LIMIT, settle } from './idempotency';

/**
 * One place that talks to the API. It never falls back to bundled sample data:
 * a failure is a failure, and the UI shows its error state.
 */
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

/**
 * The API answers in English codes. Every screen prints what it gets back, so
 * one English sentence under an Arabic button makes the whole page look
 * broken. The message is translated here, once, at the only place the error is
 * built: a specific Arabic line per code, and the server's own sentence kept
 * untouched on an English page.
 */
const ARABIC_FOR_CODE: Record<string, string> = {
  CONFLICT: 'الطلب ده مش متاح دلوقتي. راجع البيانات أو جرّب تاني.',
  VALIDATION_ERROR: 'راجع البيانات وجرّب تاني.',
  /* A guest is not an expired session: telling a visitor who never signed in
     that their session ended reads as a fault (owner, 22 Dec 2026). */
  UNAUTHORIZED: 'لازم تسجّل دخول الأول.',
  FORBIDDEN: 'مالكش صلاحية تعمل ده.',
  NOT_FOUND: 'الحاجة دي مش موجودة.',
  RATE_LIMITED: 'محاولات كتير. استنى شوية وجرّب تاني.',
  PHOTO_REQUIRED: 'محتاج صورة قبل النشر: صورة العربية للرحلة، وصورة للعرض، وصورتين على الأقل للوحدة.',
  PROFILE_PHOTO_MISSING: 'ارفع صورتك من صفحة حسابك الأول.',
  VERIFICATION_REQUIRED: 'توثيقك لسه ما اتعمدش. ابعت المستندات من صفحة التوثيق.',
  ACCOUNT_SUSPENDED: 'الحساب ده موقوف. راجع الإدارة.',
  INTERNAL: 'حصل خطأ عندنا. جرّب تاني بعد شوية.',
  NETWORK: 'النت وصلّح؟ مش قادرين نوصل للسيرفر دلوقتي.',
};

const hasArabic = (text: string) => /[\u0600-\u06FF]/.test(text);

export class ApiRequestError extends Error {
  readonly code: ApiError['code'] | 'NETWORK';
  readonly status: number;
  readonly requestId?: string;
  /** The per-field detail a validation refusal carries, when there is one. */
  readonly details?: unknown;
  /** What the server actually said, before any translation. */
  readonly serverMessage: string;

  constructor(code: ApiError['code'] | 'NETWORK', message: string, status = 0, requestId?: string, details?: unknown) {
    const arabicPage = typeof document === 'undefined' || document.documentElement.lang !== 'en';
    const translated = arabicPage && !hasArabic(message) ? ARABIC_FOR_CODE[code] : undefined;
    super(translated ?? message);
    this.serverMessage = message;
    this.details = details;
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function catalogRequest<T>(path: string, init?: RequestInit): Promise<T> {
  /* The session answer is asked for fresh every time: a cached «signed out»
     outlives the sign-in that changed it (owner, 25 Dec 2026). */
  if (path === '/auth/me') init = { ...init, cache: 'no-store' };
  let answer = await sendRequest<T>(path, init);
  /* A read that never answers is retried once before the screen gives up. One
     stalled connection used to decide that a signed-in student was signed out,
     and every page then showed him a sign-in link (owner, 25 Dec 2026). */
  const read = !WRITE_METHODS.has((init?.method ?? 'GET').toUpperCase());
  if (read && answer.error && answer.status === 0) {
    await sleep(400);
    answer = await sendRequest<T>(path, init);
  }
  /* The same write is already open on the server: wait for its answer instead of
     telling the person it failed. The key is unchanged, so whichever answer comes
     back is the answer to this one piece of work. */
  for (let attempt = 0; attempt < RETRY_LIMIT && isStillProcessing(answer.status, answer.error?.message); attempt += 1) {
    await sleep(RETRY_DELAY_MS);
    answer = await sendRequest<T>(path, init);
  }
  /* The desk's second factor: the first attempt is made without a code, and a
     refusal that asks for one is answered once, with the code the person
     typed, and nothing else changes. */
  if (
    answer.error &&
    (answer.error.code === 'MFA_REQUIRED' || answer.error.code === 'MFA_CODE_INVALID') &&
    hasMfaAsker()
  ) {
    const code = await askMfaCode();
    if (code) {
      const retry = await sendRequest<T>(path, {
        ...init,
        headers: { ...(init?.headers ?? {}), 'x-mfa-code': code },
      });
      if (retry.data !== undefined) return retry.data;
      throw new ApiRequestError(
        retry.error?.code ?? 'INTERNAL_ERROR',
        retry.error?.message ?? 'Request failed',
        retry.status,
        retry.error?.requestId,
        retry.error?.details,
      );
    }
  }
  if (answer.data !== undefined) return answer.data;
  throw new ApiRequestError(
    answer.error?.code ?? 'INTERNAL_ERROR',
    answer.error?.message ?? `Request failed with status ${answer.status}`,
    answer.status,
    answer.error?.requestId,
    answer.error?.details,
  );
}

type Answer<T> = {
  status: number;
  data?: T;
  error?: { code?: ApiRequestError['code']; message?: string; requestId?: string; details?: unknown } | null;
};

/**
 * A server-sent stream from the assistant.
 *
 * The answer arrives in events: `answer` twice at most (the catalogue's answer
 * first, the model's refinement second) and `done` with the citations. The caller
 * decides what to draw, so the screen can show words while the rest is written.
 */
export async function streamRequest(
  path: string,
  body: unknown,
  onEvent: (event: string, data: Record<string, unknown>) => void,
): Promise<void> {
  /* A stream that never closes would leave the box on «بيكتب…» and the input
     locked for ever, so the reader has a deadline of its own: twenty seconds
     after the last frame, it gives up and says so (review, 22 Dec 2026). */
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 20_000);
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream', 'x-csrf-token': csrfToken() },
    body: JSON.stringify(body),
    signal: controller.signal,
  }).finally(() => clearTimeout(deadline));
  if (!response.ok || !response.body) throw new ApiRequestError('NETWORK', 'The assistant is not reachable.', response.status);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let idle = setTimeout(() => controller.abort(), 20_000);
  for (;;) {
    const { done, value } = await reader.read().finally(() => {
      clearTimeout(idle);
      idle = setTimeout(() => controller.abort(), 20_000);
    });
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      const event = /^event: (.+)$/m.exec(part)?.[1]?.trim();
      const payload = /^data: (.+)$/m.exec(part)?.[1];
      if (!event || !payload) continue;
      try {
        onEvent(event, JSON.parse(payload) as Record<string, unknown>);
      } catch {
        /* a malformed frame is skipped, the stream carries on */
      }
    }
  }
  clearTimeout(idle);
}

/* A request that never answers leaves a screen on its skeleton for ever, with
   nothing to read and nothing to press. Every call gets a deadline of its own,
   unless the caller brought one (the assistant's stream does). */
const REQUEST_TIMEOUT_MS = 20_000;

async function sendRequest<T>(path: string, init?: RequestInit): Promise<Answer<T>> {
  let response: Response;
  const deadline = init?.signal ? null : new AbortController();
  const timer = deadline ? setTimeout(() => deadline.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    const method = (init?.method ?? 'GET').toUpperCase();
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      ...(deadline ? { signal: deadline.signal } : {}),
      credentials: 'include',
      headers: {
        accept: 'application/json',
        /* A body written as text is JSON: the API reads it as JSON, and a write
           that arrives without the header is refused before it reaches the
           route (deploy review, 23 Dec 2026). */
        ...(typeof init?.body === 'string' ? { 'content-type': 'application/json' } : {}),
        ...(WRITE_METHODS.has(method)
          ? { 'x-csrf-token': csrfToken(), 'idempotency-key': keyFor(method, path, init?.body as BodyInit | null | undefined) }
          : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiRequestError('NETWORK', 'The API took too long to answer.');
    }
    throw new ApiRequestError('NETWORK', 'The API is not reachable.');
  } finally {
    if (timer) clearTimeout(timer);
  }

  let body: ApiResult<T> | null = null;
  try {
    body = (await response.json()) as ApiResult<T>;
  } catch {
    body = null;
  }

  if (!response.ok || !body || body.ok === false) {
    /* A refusal that is the server's fault keeps the key, so the retry the
       person makes is still the same piece of work. A refusal about what they
       asked for (validation, conflict) is settled: fixing the input and sending
       again is new work with its own key. */
    const status = response.status;
    /* A session that ended while the page was open answers 401. The page says so
       by announcing it once, and the shell sends the person to the sign-in with
       the page they were on, instead of leaving a raw 401 on screen
       (review, 23 Dec 2026). */
    if (status === 401 && !path.startsWith('/auth/')) {
      window.dispatchEvent(new CustomEvent('sahl:session-ended'));
    }
    const inFlight = isStillProcessing(status, body && body.ok === false ? body.error?.message : null);
    if (status < 500 && !inFlight) settle(String(init?.method ?? 'GET'), path, init?.body as BodyInit | null | undefined);
    return { status, error: body && body.ok === false ? body.error : null };
  }

  settle(String(init?.method ?? 'GET'), path, init?.body as BodyInit | null | undefined);
  return { status: response.status, data: body.data };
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
  /** What the automated reader said, as advice for the admin and a hint for the owner. */
  aiVerdict?: string | null;
  aiReason?: string | null;
  aiProblems?: string[];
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

export type DriverTripRow = {
  id: string;
  origin: string;
  destination: string;
  departAt: string;
  seatsTotal: number;
  seatsBooked: number;
  seatPrice: string;
  status: string;
  cancelledReason: string | null;
  vehicle: { make: string; model: string; plateNumber: string } | null;
  bookings: number;
};

export type TripThreadView = {
  id: string;
  trip: { id: string; from: string; to: string; departAt: string; price: string | null };
  with: { id: string; name: string; nameEn: string | null };
  lastMessageAt: string;
};

export type OfferThreadView = {
  id: string;
  offer: { id: string; title: string; titleEn: string | null; price: string | null; shop: string; slug: string };
  with: { id: string; name: string; nameEn: string | null };
  lastMessageAt: string;
};

export type AdminQueueRow = {
  id: string;
  status: string;
  role: string;
  submittedAt: string;
  decidedAt?: string | null;
  decisionReason?: string | null;
  waitingOn: 'ADMIN' | 'APPLICANT' | null;
  applicant: { id: string; fullName: string; email: string; phone: string; role: string };
  documents: Array<{ id: string; type: string; status: string; mimeType: string; sizeBytes: number; aiVerdict?: string | null; aiReason?: string | null; aiProblems?: string[] }>;
};

export type AdminVehicleRow = {
  id: string;
  status: string;
  make: string;
  model: string;
  year: number | null;
  plateNumber: string;
  color: string | null;
  seats: number;
  createdAt: string;
  driver: { id: string; fullName: string; email: string; phone: string };
};

export type AdminPropertyRow = {
  id: string;
  title: string;
  area: string;
  addressLine: string;
  monthlyRent: string;
  rooms: number;
  bathrooms: number;
  furnishing: string;
  status: string;
  createdAt: string;
  photos: number;
  owner: { id: string; fullName: string; email: string; phone: string };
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
  /* The owner's shops, sent with the page so the desk needs one request. */
  shops?: Array<{ id: string; name: string; nameEn?: string | null; logoUrl: string | null; verificationStatus: string; isActive: boolean }>;
  /* New orders sitting on the owner's other shops: an order must never be
     invisible because the desk is open on a different shop. */
  waitingElsewhere?: Array<{ restaurantId: string; name: string; count: number }>;
  business: { name: string | null; nameEn?: string | null; area: string | null; verificationStatus: string; active: boolean };
  counts: { waiting: number; inProgress: number; approvedOffers: number; sales: string | null; salesScope: 'shop' | 'all' };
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
export type MyProfile = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  preferredLocale: 'AR' | 'EN';
  emailVerified: boolean;
  phoneVerified: boolean;
  createdAt: string;
  avatarUrl?: string | null;
  university?: string | null;
  faculty?: string | null;
  academicYear?: string | null;
  city?: string | null;
  gender?: 'MALE' | 'FEMALE' | null;
};

const putJson = <T>(path: string, body?: unknown) =>
  catalogRequest<T>(path, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });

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
  photoUrl?: string | null;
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
  photoUrl?: string | null;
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
  platform: {
    currency: string;
    feesOwed: string;
    feesAreEstimate: boolean;
    redeemedCodes: number;
    issuedCodes: number;
    /* What the platform gave away in coupons: its own cost, not the shop's. */
    couponDiscount?: string;
    couponOrders?: number;
  };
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

/** The account's own photo: the file goes up as the raw body, and the API keeps
 *  it and puts the address on the account, which is what the provider pages ask
 *  for before anything is published. */
export async function uploadAvatar(file: File): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/me/avatar`, {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json', 'content-type': file.type, 'x-csrf-token': csrfToken() },
      body: file,
    });
  } catch {
    throw new ApiRequestError('NETWORK', 'The API is not reachable.');
  }
  const body = (await response.json().catch(() => null)) as ApiResult<{ user: { avatarUrl: string } }> | null;
  if (!response.ok || !body || body.ok === false) {
    const error = body && body.ok === false ? body.error : null;
    throw new ApiRequestError(
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? `Upload failed with status ${response.status}`,
      response.status,
    );
  }
  return body.data.user.avatarUrl;
}

export type ProviderComplaint = {
  id: string;
  reference: string;
  category: string;
  description: string;
  status: string;
  resolution: string | null;
  resolvedAt: string | null;
  createdAt: string;
  about: string;
};

export const api = {
  providerComplaints: () =>
    catalogRequest<{ items: ProviderComplaint[]; counts: { open: number; resolved: number } }>('/provider/complaints'),
  bookRide: (body: { tripId: string; seats: number; note?: string }, attemptKey?: string) =>
    postJson<{ booking: { id: string; reference: string; status: string; seats: number; totalAmount: string } }>('/me/ride-bookings', body, attemptKey),
  studySpots: () => catalogRequest<{ spots: StudySpotRow[] }>('/provider/study-spots'),
  publishStudySpot: (spotId: string) =>
    catalogRequest<{ spot: { id: string; status: string } }>(`/provider/study-spots/${spotId}/publish`, { method: 'POST' }),
  addStudySpot: (body: StudySpotInput) => postJson<{ spot: StudySpotRow }>('/provider/study-spots', body),
  updateStudySpot: (id: string, body: Partial<StudySpotInput>) =>
    patchJson<{ spot: StudySpotRow }>(`/provider/study-spots/${id}`, body),
  finance: (from: string, to: string) =>
    catalogRequest<{ report: FinanceReport }>(`/admin/reports/finance?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  vehicles: () => catalogRequest<{ vehicles: VehicleRow[] }>('/provider/vehicles'),
  adminVehicles: (status = 'PENDING_REVIEW') =>
    catalogRequest<{ vehicles: AdminVehicleRow[] }>(`/admin/vehicles?status=${encodeURIComponent(status)}`),
  adminVehicleDecision: (id: string, body: { decision: 'APPROVE' | 'REJECT'; reason?: string }) =>
    postJson<{ vehicle: { id: string; status: string } }>(`/admin/vehicles/${id}/decision`, body),
  publishProperty: (id: string) =>
    postJson<{ property: { id: string; status: string } }>(`/provider/properties/${id}/publish`, {}),
  addProperty: (body: {
    title: string;
    description: string;
    propertyType: 'FULL_APARTMENT' | 'ROOM' | 'SHARED_HOUSING';
    addressLine: string;
    area: string;
    monthlyRent: string;
    rooms: number;
    furnishing: 'FURNISHED' | 'SEMI_FURNISHED' | 'UNFURNISHED';
    images?: string[];
  }) => postJson<{ property: { id: string; status: string } }>('/provider/properties', body),
  /** An offer a shop sends waits for the desk; this is the one click that accepts it. */
  approveOffer: (scope: 'admin' | 'provider', id: string) =>
    patchJson<{ offer: { id: string; status: string } }>(
      `${scope === 'admin' ? '/admin/offers' : '/provider/offers'}/${id}`,
      { status: 'APPROVED' },
    ),
  adminTrips: (status = 'PUBLISHED') =>
    catalogRequest<{
      trips: Array<{
        id: string;
        origin: string;
        destination: string;
        departAt: string;
        seatsTotal: number;
        seatsBooked: number;
        seatPrice: string;
        status: string;
        driver: { id: string; fullName: string; phone: string };
        vehicle: string | null;
      }>;
    }>(`/admin/trips?status=${encodeURIComponent(status)}`),
  adminCancelTrip: (id: string, reason: string) =>
    postJson<{ trip: { id: string; status: string } }>(`/admin/trips/${id}/cancel`, { reason }),
  adminProperties: (status = 'PENDING_REVIEW') =>
    catalogRequest<{ properties: AdminPropertyRow[] }>(`/admin/properties?status=${encodeURIComponent(status)}`),
  adminPropertyStatus: (id: string, body: { status: 'SUSPENDED' | 'AVAILABLE' | 'UNAVAILABLE' | 'REJECTED'; reason: string }) =>
    postJson<{ property: { id: string; status: string } }>(`/admin/properties/${id}/status`, body),
  addVehicle: (body: VehicleInput) => postJson<{ vehicle: VehicleRow }>('/provider/vehicles', body),
  updateVehicle: (id: string, body: Partial<VehicleInput>) => patchJson<{ vehicle: VehicleRow }>(`/provider/vehicles/${id}`, body),
  cancelRide: (id: string) => postJson<{ booking: { id: string; status: string } }>(`/me/ride-bookings/${id}/cancel`),
  requestHousing: (body: { propertyId: string; kind?: 'RENT' | 'VIEWING'; viewingAt?: string; viewingSlotId?: string; message?: string; contactPhone: string; preferredMoveIn?: string }, attemptKey?: string) =>
    postJson<{ request: { id: string; reference: string; status: string } }>('/me/housing-requests', body, attemptKey),
  housingThreadStart: (body: { propertyId: string; body: string }) =>
    postJson<{ thread: { id: string } }>('/me/housing-threads', body),
  housingThreads: () => catalogRequest<{ threads: Array<{ id: string; property: { id: string; title: string }; with: { name: string } }> }>('/me/housing-threads'),
  housingThread: (id: string) =>
    catalogRequest<{ thread: { id: string; with: { name: string } }; messages: Array<{ id: string; mine: boolean; body: string; createdAt: string }> }>(`/me/housing-threads/${id}`),
  ownerHousingThreads: () =>
    catalogRequest<{ threads: Array<{ id: string; property: { id: string; title: string }; with: { name: string } }> }>(
      '/provider/housing-threads',
    ),
  ownerHousingThread: (id: string) =>
    catalogRequest<{ thread: { id: string; with: { name: string } }; messages: Array<{ id: string; mine: boolean; body: string; createdAt: string }> }>(
      `/provider/housing-threads/${id}`,
    ),
  ownerHousingThreadSend: (id: string, body: string) =>
    postJson<{ message: { id: string } }>(`/provider/housing-threads/${id}/messages`, { body }),
  housingThreadSend: (id: string, body: string) =>
    postJson<{ message: { id: string } }>(`/me/housing-threads/${id}/messages`, { body }),
  withdrawHousing: (id: string) => postJson<{ request: { id: string; status: string } }>(`/me/housing-requests/${id}/withdraw`),
  orderFood: (body: {
    offerId: string;
    quantity: number;
    fulfillmentType: 'PICKUP' | 'DELIVERY';
    note?: string;
    couponCode?: string;
    address?: { line1: string; area: string; city: string; notes?: string; phone: string };
  }, attemptKey?: string) =>
    postJson<{ order: { id: string; reference: string; status: string; subtotal: string; deliveryFee: string; total: string } }>('/me/orders', body, attemptKey),
  cancelOrder: (id: string) => postJson<{ order: { id: string; status: string } }>(`/me/orders/${id}/cancel`),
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
  myReviews: () =>
    catalogRequest<{
      waiting: Array<{ targetType: string; targetId: string; label: string }>;
      written: Array<{ id: string; targetType: string; targetId: string; rating: number; comment: string | null; status: string; createdAt: string }>;
    }>('/me/reviews'),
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
  /* The study-place discount card: issued once per place and kept. */
  studyPass: (spotId: string) =>
    postJson<{
      pass: { code: string; percent: number; createdAt: string; spot: { id: string; name: string; nameEn: string | null; area: string; price: string | null } };
      reused: boolean;
    }>('/me/study-passes', { spotId }),
  wallet: () =>
    catalogRequest<{
      balance: number;
      currency: string;
      entries: Array<{ id: string; amount: number; reason: string; reference: string | null; note: string | null; noteEn: string | null; createdAt: string }>;
    }>('/me/wallet'),
  markRead: (body: { id?: string; all?: boolean }) => postJson<{ marked: number }>('/me/notifications/read', body),
  profile: () => catalogRequest<{ profile: MyProfile }>('/me/profile'),
  updateProfile: (body: {
    fullName?: string;
    preferredLocale?: 'AR' | 'EN';
    university?: string;
    faculty?: string;
    academicYear?: string;
    city?: string;
    gender?: 'MALE' | 'FEMALE';
  }) =>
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
    catalogRequest<{ restaurants: Array<{ id: string; name: string; nameEn?: string | null; logoUrl: string | null; verificationStatus: string; isActive: boolean }> }>(
      '/provider/restaurants',
    ),
  restaurantDashboard: (restaurantId?: string | null) =>
    catalogRequest<RestaurantDashboard>(
      restaurantId ? `/provider/dashboard/restaurant?restaurantId=${encodeURIComponent(restaurantId)}` : '/provider/dashboard/restaurant',
    ),

  advanceOrder: (
    orderId: string,
    status: 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'ARRIVED' | 'COMPLETED' | 'CANCELLED',
    proof?: { proofUrl?: string; proofNote?: string },
  ) =>
    catalogRequest<{ order: { id: string; reference: string; status: string } }>(`/provider/orders/${orderId}/status`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status, ...(proof ?? {}) }),
    }),

  /* The same order again, priced today. */
  reorder: (orderId: string) =>
    catalogRequest<{ order: { id: string; reference: string; total: string | null; status: string } }>(`/me/orders/${orderId}/reorder`, {
      method: 'POST',
    }),

  /* Coupons the desk writes: a percentage, a ceiling, and a date it stops. */
  coupons: () =>
    catalogRequest<{ coupons: Array<{ id: string; code: string; percent: number; maxUses: number | null; usedCount: number; minSubtotal: string | null; expiresAt: string | null; active: boolean; note: string | null; createdAt: string }> }>('/admin/coupons'),

  createCoupon: (body: { code: string; percent: number; maxUses?: number; minSubtotal?: number; expiresAt?: string; note?: string }) =>
    catalogRequest<{ coupon: { id: string; code: string; percent: number } }>('/admin/coupons', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),

  toggleCoupon: (id: string) =>
    catalogRequest<{ coupon: { id: string; active: boolean } }>(`/admin/coupons/${id}/toggle`, { method: 'POST' }),

  checkCoupon: (code: string, subtotal: number) =>
    catalogRequest<{ coupon: { code: string; percent: number; discount: string; total: string } }>('/me/coupons/check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, subtotal }),
    }),

  /* What people said about my places, and my answer under it. */
  providerReviews: () =>
    catalogRequest<{
      reviews: Array<{ id: string; target: string | null; rating: number; comment: string | null; reply: string | null; repliedAt: string | null; author: string; createdAt: string }>;
      unanswered: number;
    }>('/provider/reviews'),

  replyToReview: (reviewId: string, body: string) =>
    catalogRequest<{ review: { id: string; reply: string | null; repliedAt: string | null } }>(`/provider/reviews/${reviewId}/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ body }),
    }),

  acceptOrder: (orderId: string) =>
    catalogRequest<{ order: { id: string; reference: string; status: string } }>(
      `/provider/orders/${orderId}/accept`,
      { method: 'POST' },
    ),

  adminOverview: () => catalogRequest<AdminOverview>('/admin/overview'),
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
  driverTrips: () => catalogRequest<{ trips: DriverTripRow[] }>('/provider/trips'),
  cancelTrip: (tripId: string, reason: string) =>
    postJson<{ trip: { id: string; status: string }; notified: number }>(`/provider/trips/${tripId}/cancel`, { reason }),
  publishTrip: (tripId: string, options?: { confirmHighPrice?: boolean }) =>
    catalogRequest<{ trip: { id: string; status: string } }>(`/provider/trips/${tripId}/publish`, {
      ...(options?.confirmHighPrice ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmHighPrice: true }) } : {}),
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

  /** The conversation between a student and a shop. */
  offerThreads: () => catalogRequest<{ threads: OfferThreadView[] }>('/me/offer-threads'),
  offerThread: (id: string) =>
    catalogRequest<{ thread: OfferThreadView; messages: Array<{ id: string; mine: boolean; body: string; createdAt: string }> }>(
      `/me/offer-threads/${id}`,
    ),
  startOfferThread: (offerId: string, body: string) =>
    postJson<{ thread: OfferThreadView }>('/me/offer-threads', { offerId, body }),
  sendOfferMessage: (id: string, body: string) =>
    postJson<{ message: { id: string; mine: boolean; body: string } }>(`/me/offer-threads/${id}/messages`, { body }),

  /** The conversation between a student and a driver. */
  tripThreads: () => catalogRequest<{ threads: TripThreadView[] }>('/me/trip-threads'),
  tripThread: (id: string) =>
    catalogRequest<{ thread: TripThreadView; messages: Array<{ id: string; mine: boolean; body: string; createdAt: string }> }>(
      `/me/trip-threads/${id}`,
    ),
  startTripThread: (tripId: string, body: string) => postJson<{ thread: TripThreadView }>('/me/trip-threads', { tripId, body }),
  sendTripMessage: (id: string, body: string) =>
    postJson<{ message: { id: string; mine: boolean; body: string } }>(`/me/trip-threads/${id}/messages`, { body }),
  myOptions: () => catalogRequest<{ requests: StudentOptionRow[] }>('/me/options'),
  askOption: (body: { kind: 'CAR' | 'HOUSING' | 'PLACE'; note: string; placeName?: string; area?: string }) =>
    postJson<{ request: StudentOptionRow }>('/me/options', body),
  myComplaints: () => catalogRequest<{ complaints: ComplaintRow[] }>('/me/complaints'),
  fileComplaint: (body: {
    targetType: 'TRIP' | 'PROPERTY' | 'RESTAURANT' | 'OFFER' | 'USER' | 'OTHER';
    targetId?: string;
    category: 'ORDER' | 'RIDE' | 'HOUSING' | 'ACCOUNT' | 'PAYMENT' | 'OTHER';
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
  /** A colleague's lost phone: clears their second factor, with the reason on record. */
  /* A support session: a separate, audited session on the person's account. */
  /* The number the owner shows to students, and whether it shows at all. */
  ownerContact: () => catalogRequest<{ contact: { whatsapp: string | null; visible: boolean } }>('/provider/properties/contact'),
  setOwnerContact: (body: { whatsapp: string | null; visible: boolean }) =>
    putJson<{ contact: { whatsapp: string | null; visible: boolean } }>('/provider/properties/contact', body),
  impersonateUser: (userId: string, reason: string) =>
    postJson<{ impersonating: boolean; userId: string; name: string; role: string }>('/admin/impersonate', { userId, reason }),
  resetUserMfa: (id: string, reason: string) => postJson<{ reset: boolean }>(`/admin/users/${id}/mfa-reset`, { reason }),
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

