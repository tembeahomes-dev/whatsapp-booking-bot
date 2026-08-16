import "dotenv/config";
import express from "express";
import {
  checkAvailability,
  getQuote,
  createHold,
  confirmBooking,
  cancelBooking,
  listUpcomingBookings,
} from "./booking.js";

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;

// --- Health check ---
app.get("/health", (req, res) => res.json({ ok: true }));

// --- Availability ---
// GET /availability?checkIn=2026-09-01&checkOut=2026-09-04
app.get("/availability", async (req, res) => {
  try {
    const { checkIn, checkOut } = req.query;
    if (!checkIn || !checkOut) {
      return res.status(400).json({ error: "checkIn and checkOut are required (YYYY-MM-DD)" });
    }
    const result = await checkAvailability(checkIn, checkOut);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Quote ---
app.get("/quote", (req, res) => {
  try {
    const { checkIn, checkOut, guests } = req.query;
    if (!checkIn || !checkOut) {
      return res.status(400).json({ error: "checkIn and checkOut are required (YYYY-MM-DD)" });
    }
    const quote = getQuote(checkIn, checkOut, guests ? Number(guests) : 1);
    res.json(quote);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// --- Create a tentative hold (before payment) ---
app.post("/holds", async (req, res) => {
  try {
    const { checkIn, checkOut, guestName, guestPhone, guests } = req.body;
    if (!checkIn || !checkOut) {
      return res.status(400).json({ error: "checkIn and checkOut are required" });
    }
    const availability = await checkAvailability(checkIn, checkOut);
    if (!availability.available) {
      return res.status(409).json({ error: "Not available", availability });
    }
    const quote = getQuote(checkIn, checkOut, guests || 1);
    const hold = await createHold({ checkIn, checkOut, guestName, guestPhone, guests, quote });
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
