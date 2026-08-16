import "dotenv/config";
import express from "express";
import {
  checkAvailability,
  getQuote,
  createHold,
  confirmBooking,
  cancelBooking,
  listUpcomingBookings,
  UNIT_TYPES,
} from "./booking.js";
import { sendWhatsAppMessage, extractIncomingMessage } from "./whatsapp.js";
import { handleIncomingMessage } from "./conversation.js";

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const WEBHOOK_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN;

// --- Health check ---
app.get("/health", (req, res) => res.json({ ok: true }));

// --- WhatsApp webhook verification (Meta calls this once, on setup) ---
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === WEBHOOK_VERIFY_TOKEN) {
    console.log("Webhook verified successfully.");
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// --- WhatsApp webhook: incoming guest messages arrive here ---
app.post("/webhook", async (req, res) => {
  console.log("Webhook POST received:", JSON.stringify(req.body));

  // Respond immediately — WhatsApp expects a fast 200, retries otherwise.
  res.sendStatus(200);

  const incoming = extractIncomingMessage(req.body);
  console.log("Extracted incoming message:", JSON.stringify(incoming));
  if (!incoming || incoming.type !== "text") return;

  try {
    const reply = await handleIncomingMessage(incoming.from, incoming.text);
    await sendWhatsAppMessage(incoming.from, reply);
  } catch (err) {
    console.error("Error handling incoming message:", err);
    try {
      await sendWhatsAppMessage(
        incoming.from,
        "Sorry, something went wrong on our end. Please try again in a moment."
      );
    } catch (sendErr) {
      console.error("Also failed to send error message:", sendErr);
    }
  }
});

// --- List unit types and their rates ---
app.get("/unit-types", (req, res) => res.json(UNIT_TYPES));

// --- Availability ---
// GET /availability?unitType=2BR&checkIn=2026-09-01&checkOut=2026-09-04
app.get("/availability", async (req, res) => {
  try {
    const { unitType, checkIn, checkOut } = req.query;
    if (!unitType || !checkIn || !checkOut) {
      return res.status(400).json({ error: "unitType, checkIn and checkOut are required" });
    }
    const result = await checkAvailability(unitType, checkIn, checkOut);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Quote ---
app.get("/quote", (req, res) => {
  try {
    const { unitType, checkIn, checkOut, guests } = req.query;
    if (!unitType || !checkIn || !checkOut) {
      return res.status(400).json({ error: "unitType, checkIn and checkOut are required" });
    }
    const quote = getQuote(unitType, checkIn, checkOut, guests ? Number(guests) : 1);
    res.json(quote);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// --- Create a tentative hold (before payment) ---
app.post("/holds", async (req, res) => {
  try {
    const { unitType, checkIn, checkOut, guestName, guestPhone, guests } = req.body;
    if (!unitType || !checkIn || !checkOut) {
      return res.status(400).json({ error: "unitType, checkIn and checkOut are required" });
    }
    const availability = await checkAvailability(unitType, checkIn, checkOut);
    if (!availability.available) {
      return res.status(409).json({ error: "Not available", availability });
    }
    const quote = getQuote(unitType, checkIn, checkOut, guests || 1);
    const hold = await createHold({ unitType, checkIn, checkOut, guestName, guestPhone, guests, quote });
    res.json({ ...hold, quote });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Confirm a hold after payment succeeds ---
app.post("/holds/:eventId/confirm", async (req, res) => {
  try {
    const { paymentRef } = req.body;
    const result = await confirmBooking(req.params.eventId, paymentRef);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Cancel a hold or booking ---
app.delete("/holds/:eventId", async (req, res) => {
  try {
    const result = await cancelBooking(req.params.eventId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- List upcoming bookings (simple host view) ---
app.get("/bookings", async (req, res) => {
  try {
    const days = req.query.daysAhead ? Number(req.query.daysAhead) : 90;
    const bookings = await listUpcomingBookings(days);
    res.json(bookings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Booking API running on http://localhost:${PORT}`);
});
