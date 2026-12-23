import { HttpError } from './http.js';

/**
 * One place that decides which request state may follow which (audit 3.1).
 * Every route that changes a status goes through `assertTransition`, so an
 * illegal move is refused the same way everywhere, and the same table is what
 * the tests walk. A finished state has an empty list: nothing leaves it.
 */
export type Lifecycle =
  | 'RIDE_BOOKING'
  | 'HOUSING_REQUEST'
  | 'ORDER'
  | 'PAYMENT';

const RIDE_BOOKING: Record<string, string[]> = {
  REQUESTED: ['ACCEPTED', 'REJECTED', 'CANCELLED_BY_STUDENT'],
  ACCEPTED: ['COMPLETED', 'NO_SHOW', 'CANCELLED_BY_STUDENT', 'CANCELLED_BY_DRIVER'],
  REJECTED: [],
  CANCELLED_BY_STUDENT: [],
  CANCELLED_BY_DRIVER: [],
  COMPLETED: [],
  NO_SHOW: [],
};

/* A housing request is a conversation with a place at the end of it: the student
   asks, the owner answers, the student confirms, and the unit is held. Either
   side can step out before the confirmation (owner, 23 Dec 2026). */
const HOUSING_REQUEST: Record<string, string[]> = {
  SUBMITTED: ['VIEWED', 'ACCEPTED', 'DECLINED', 'WITHDRAWN'],
  VIEWED: ['ACCEPTED', 'DECLINED', 'WITHDRAWN'],
  ACCEPTED: ['CONFIRMED', 'WITHDRAWN', 'COMPLETED'],
  CONFIRMED: ['COMPLETED'],
  DECLINED: [],
  WITHDRAWN: [],
  COMPLETED: [],
};

/* The order's stages, in order: placed, accepted, being prepared, picked up by
   the driver, on the way, at the door, delivered. A stage never moves back and
   none is skipped; cancelling stops being possible once the driver has the
   food (owner, 23 Dec 2026). */
const ORDER: Record<string, string[]> = {
  NEW: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  /* READY hands over two ways: out to the door, or across the counter for a
     pickup. The second one had no edge at all, so a pickup order could never be
     finished (deploy review, 23 Dec 2026). */
  READY: ['OUT_FOR_DELIVERY', 'COMPLETED'],
  OUT_FOR_DELIVERY: ['ARRIVED'],
  ARRIVED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

const PAYMENT: Record<string, string[]> = {
  PENDING: ['PAID', 'CANCELLED', 'REFUNDED'],
  PAID: ['REFUNDED'],
  CANCELLED: [],
  REFUNDED: [],
};

const TABLES: Record<Lifecycle, Record<string, string[]>> = {
  RIDE_BOOKING,
  HOUSING_REQUEST,
  ORDER,
  PAYMENT,
};

/** A refusal or a cancellation must say why; the person on the other side reads it. */
export function requiresReason(to: string): boolean {
  return ['REJECTED', 'DECLINED', 'CANCELLED', 'CANCELLED_BY_DRIVER', 'NO_SHOW'].includes(to);
}

export function canTransition(kind: Lifecycle, from: string, to: string): boolean {
  return (TABLES[kind][from] ?? []).includes(to);
}

export function assertTransition(kind: Lifecycle, from: string, to: string, message?: string): void {
  if (canTransition(kind, from, to)) return;
  throw new HttpError(409, 'CONFLICT', message ?? 'That request cannot move there from its current state.', {
    status: from,
    allowed: TABLES[kind][from] ?? [],
  });
}

/** Same rule, but as an `updateMany` guard so two racing calls cannot both win. */
export function guard(kind: Lifecycle, from: string, to: string): { status: string } {
  assertTransition(kind, from, to);
  return { status: from };
}

export function nextStatuses(kind: Lifecycle, from: string): string[] {
  return TABLES[kind][from] ?? [];
}
