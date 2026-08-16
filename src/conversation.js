import { checkAvailability, getQuote, createHold, UNIT_TYPES } from "./booking.js";

/**
 * In-memory conversation state per guest phone number.
 * NOTE: this resets whenever the server restarts (e.g. Render free tier
 * sleeping/waking, or a redeploy). Fine for testing; for production a
 * persistent store (e.g. a dedicated Calendar event, or a small database)
 * would be more durable.
 */
const sessions = new Map();

function getSession(phone) {
  if (!sessions.has(phone)) {
    sessions.set(phone, { step: "START", data: {} });
  }
  return sessions.get(phone);
}

function resetSession(phone) {
  sessions.set(phone, { step: "START", data: {} });
}

const UNIT_LIST = Object.entries(UNIT_TYPES)
  .map(([code, u]) => `${code} — ${u.label} (KES ${u.nightlyRate}/night)`)
  .join("\n");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Processes one incoming guest message and returns the reply text.
 * This is a simple linear flow: unit type -> check-in -> check-out ->
 * quote -> confirm -> hold created -> payment instructions.
 */
export async function handleIncomingMessage(phone, text) {
  const session = getSession(phone);
  const lower = text.trim().toLowerCase();

  if (lower === "hi" || lower === "hello" || lower === "start" || lower === "menu") {
    resetSession(phone);
    return (
      `Welcome to Tembea Homes! 🏡\n\n` +
      `Which unit would you like?\n${UNIT_LIST}\n\n` +
      `Reply with the code, e.g. "1BR".`
    );
  }

  switch (session.step) {
    case "START": {
      const code = text.trim().toUpperCase();
      if (!UNIT_TYPES[code]) {
        return (
          `Sorry, I didn't catch that. Which unit would you like?\n${UNIT_LIST}\n\n` +
          `Reply with the code, e.g. "1BR".`
        );
      }
      session.data.unitType = code;
      session.step = "CHECK_IN";
      return `Great — ${UNIT_TYPES[code].label}. What's your check-in date? (format: YYYY-MM-DD)`;
    }

    case "CHECK_IN": {
      if (!DATE_RE.test(text.trim())) {
        return `Please send the check-in date as YYYY-MM-DD, e.g. 2026-09-01.`;
      }
      session.data.checkIn = text.trim();
      session.step = "CHECK_OUT";
      return `And your check-out date? (format: YYYY-MM-DD)`;
    }

    case "CHECK_OUT": {
      if (!DATE_RE.test(text.trim())) {
        return `Please send the check-out date as YYYY-MM-DD, e.g. 2026-09-04.`;
      }
      session.data.checkOut = text.trim();

      const { unitType, checkIn } = session.data;
      const checkOut = text.trim();

      let availability;
      try {
        availability = await checkAvailability(unitType, checkIn, checkOut);
      } catch (err) {
        return `Sorry, something went wrong checking availability: ${err.message}`;
      }

      if (!availability.available) {
        session.step = "CHECK_IN";
        const reason = availability.reason || "those dates are not available.";
        return `Sorry, ${reason} Want to try different dates? Send a new check-in date (YYYY-MM-DD).`;
      }

      const quote = getQuote(unitType, checkIn, checkOut, 1);
      session.data.quote = quote;
      session.step = "CONFIRM";

      return (
        `Here's your quote:\n\n` +
        `${quote.unitLabel}, ${quote.nights} night(s)\n` +
        `Rate: KES ${quote.nightlyRate}/night\n` +
        `Subtotal: KES ${quote.subtotal}\n` +
        (quote.cleaningFee ? `Cleaning fee: KES ${quote.cleaningFee}\n` : "") +
        `Total: KES ${quote.total}\n\n` +
        `${quote.note}\n\n` +
        `Reply "YES" to hold these dates, or "NO" to start over.`
      );
    }

    case "CONFIRM": {
      if (lower === "yes" || lower === "y") {
        const { unitType, checkIn, checkOut, quote } = session.data;
        let hold;
        try {
          hold = await createHold({
            unitType,
            checkIn,
            checkOut,
            guestPhone: phone,
            guests: 1,
            quote,
          });
        } catch (err) {
          return `Sorry, something went wrong creating your hold: ${err.message}`;
        }

        session.data.holdEventId = hold.eventId;
        session.step = "AWAITING_PAYMENT";

        return (
          `Your dates are held for ${hold.expiresInMinutes} minutes! 🎉\n\n` +
          `Total due: KES ${quote.total}\n\n` +
          `To confirm your booking, please send payment via M-Pesa to [PAYBILL/TILL NUMBER] ` +
          `and reply with your M-Pesa confirmation code.\n\n` +
          `(Note: payment processing isn't wired up yet — a human will confirm manually for now.)`
        );
      }
      if (lower === "no" || lower === "n") {
        resetSession(phone);
        return `No problem — send "hi" whenever you'd like to start again.`;
      }
      return `Please reply "YES" to hold these dates, or "NO" to cancel.`;
    }

    case "AWAITING_PAYMENT": {
      return (
        `Thanks! We've noted your message: "${text}"\n` +
        `Our team will confirm your payment shortly. ` +
        `Send "hi" if you'd like to start a new booking.`
      );
    }

    default: {
      resetSession(phone);
      return `Send "hi" to start booking with Tembea Homes.`;
    }
  }
}
