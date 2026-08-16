import "dotenv/config";
import { getCalendarClient } from "./googleAuth.js";

const CALENDAR_ID = process.env.GOOGLE_CALENDAR_ID;
const CLEANING_FEE = Number(process.env.CLEANING_FEE_KES || 0);
const MIN_NIGHTS = Number(process.env.MIN_NIGHTS || 1);
const CHECK_IN_HOUR = Number(process.env.CHECK_IN_HOUR || 14);
const CHECK_OUT_HOUR = Number(process.env.CHECK_OUT_HOUR || 11);

/**
 * Per-unit-type nightly rates. Each unit type is tracked independently on
 * the calendar (a 1BR booking does not block the 2BR or 3BR), using an
 * extendedProperty tag on each event.
 */
export const UNIT_TYPES = {
  "1BR": { label: "1 Bedroom", nightlyRate: Number(process.env.RATE_1BR_KES || 4000) },
  "2BR": { label: "2 Bedroom", nightlyRate: Number(process.env.RATE_2BR_KES || 6000) },
  "3BR": { label: "3 Bedroom", nightlyRate: Number(process.env.RATE_3BR_KES || 9000) },
};

function assertValidUnitType(unitType) {
  if (!UNIT_TYPES[unitType]) {
    throw new Error(
      `Unknown unitType "${unitType}". Must be one of: ${Object.keys(UNIT_TYPES).join(", ")}`
    );
  }
}

/** Parses "YYYY-MM-DD" into a Date at local midnight. */
function parseDate(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) throw new Error(`Invalid date: "${dateStr}"`);
  return d;
}

function nightsBetween(checkIn, checkOut) {
  const ms = parseDate(checkOut).getTime() - parseDate(checkIn).getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

/**
 * Checks whether a specific unit type is free for the given date range.
 * checkIn/checkOut are "YYYY-MM-DD" strings. checkOut is exclusive
 * (the night of checkOut is NOT booked — standard hotel-style range).
 */
export async function checkAvailability(unitType, checkIn, checkOut) {
  assertValidUnitType(unitType);

  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1) {
    return { available: false, reason: "Check-out must be after check-in." };
  }
  if (nights < MIN_NIGHTS) {
    return {
      available: false,
      reason: `Minimum stay is ${MIN_NIGHTS} nights.`,
    };
  }

  const calendar = getCalendarClient();

  const timeMin = new Date(`${checkIn}T00:00:00`).toISOString();
  const timeMax = new Date(`${checkOut}T00:00:00`).toISOString();

  const res = await calendar.events.list({
    calendarId: CALENDAR_ID,
    timeMin,
    timeMax,
    singleEvents: true,
    orderBy: "startTime",
  });

  const conflicts = (res.data.items || []).filter(
    (ev) =>
      ev.extendedProperties?.private?.bookingType === "reservation" &&
      ev.extendedProperties?.private?.unitType === unitType
  );

  return {
    available: conflicts.length === 0,
    unitType,
    nights,
    conflicts: conflicts.map((ev) => ({
      summary: ev.summary,
      start: ev.start?.date || ev.start?.dateTime,
      end: ev.end?.date || ev.end?.dateTime,
    })),
  };
}

/** Computes a price quote for a stay in a given unit type. Does not touch the calendar. */
export function getQuote(unitType, checkIn, checkOut, guests = 1) {
  assertValidUnitType(unitType);

  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1) throw new Error("Check-out must be after check-in.");

  const nightlyRate = UNIT_TYPES[unitType].nightlyRate;
  const subtotal = nights * nightlyRate;
  const total = subtotal + CLEANING_FEE;

  return {
    unitType,
    unitLabel: UNIT_TYPES[unitType].label,
    nights,
    nightlyRate,
    subtotal,
    cleaningFee: CLEANING_FEE,
    total,
    currency: "KES",
    guests,
    note: "Rate is all-inclusive except electricity, billed separately.",
  };
}

/**
 * Creates a tentative (unpaid) hold on the calendar. Use this as soon as a
 * guest commits to dates, BEFORE payment, so two guests can't double-book
 * while one is paying. Call confirmBooking() once payment clears, or
 * cancelBooking() if it expires/fails.
 */
export async function createHold(
  { unitType, checkIn, checkOut, guestName, guestPhone, guests, quote },
  holdMinutes = 30
) {
  assertValidUnitType(unitType);
  const calendar = getCalendarClient();

  const event = {
    summary: `HOLD - ${UNIT_TYPES[unitType].label} - ${guestName || "Unnamed guest"}`,
    description:
      `Tentative booking pending payment.\n` +
      `Unit: ${UNIT_TYPES[unitType].label}\n` +
      `Guest: ${guestName || "?"}\n` +
      `Phone: ${guestPhone || "?"}\n` +
      `Guests: ${guests ?? "?"}\n` +
      `Quote: ${quote?.total ?? "?"} ${quote?.currency ?? ""}`,
    start: { date: checkIn },
    end: { date: checkOut },
    colorId: "5", // yellow = tentative
    extendedProperties: {
      private: {
        bookingType: "hold",
        unitType,
        guestPhone: guestPhone || "",
        expiresAt: new Date(Date.now() + holdMinutes * 60 * 1000).toISOString(),
      },
    },
  };

  const res = await calendar.events.insert({
    calendarId: CALENDAR_ID,
    requestBody: event,
  });

  return { eventId: res.data.id, expiresInMinutes: holdMinutes };
}

/** Upgrades a hold to a confirmed, paid reservation after payment succeeds. */
export async function confirmBooking(eventId, paymentRef) {
  const calendar = getCalendarClient();

  const existing = await calendar.events.get({
    calendarId: CALENDAR_ID,
    eventId,
  });

  const res = await calendar.events.patch({
    calendarId: CALENDAR_ID,
    eventId,
    requestBody: {
      summary: existing.data.summary.replace("HOLD - ", "BOOKED - "),
      colorId: "10", // green = confirmed
      extendedProperties: {
        private: {
          ...existing.data.extendedProperties?.private,
          bookingType: "reservation",
          paymentRef: paymentRef || "",
          confirmedAt: new Date().toISOString(),
        },
      },
    },
  });

  return { eventId: res.data.id, status: "confirmed" };
}

/** Cancels a hold or a confirmed booking (e.g. payment expired or failed). */
export async function cancelBooking(eventId) {
  const calendar = getCalendarClient();
  await calendar.events.delete({ calendarId: CALENDAR_ID, eventId });
  return { eventId, status: "cancelled" };
}

/** Lists upcoming confirmed + held bookings, useful for a host dashboard later. */
export async function listUpcomingBookings(daysAhead = 90) {
  const calendar = getCalendarClient();
  const timeMin = new Date().toISOString();
  const timeMax = new Date(
    Date.now() + daysAhead * 24 * 60 * 60 * 1000
  ).toISOString();

  const res = await calendar.events.list({
    calendarId: CALENDAR_ID,
    timeMin,
    timeMax,
    singleEvents: true,
    orderBy: "startTime",
  });

  return (res.data.items || []).map((ev) => ({
    id: ev.id,
    summary: ev.summary,
    start: ev.start?.date || ev.start?.dateTime,
    end: ev.end?.date || ev.end?.dateTime,
    unitType: ev.extendedProperties?.private?.unitType || "unknown",
    type: ev.extendedProperties?.private?.bookingType || "unknown",
  }));
}

export const config = {
  CHECK_IN_HOUR,
  CHECK_OUT_HOUR,
  MIN_NIGHTS,
  CLEANING_FEE,
  UNIT_TYPES,
};
