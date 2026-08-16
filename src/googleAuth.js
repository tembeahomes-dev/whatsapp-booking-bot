import { google } from "googleapis";
import fs from "fs";
import "dotenv/config";

/**
 * Returns an authenticated Google Calendar client using a service account.
 *
 * Setup (one-time):
 * 1. Go to console.cloud.google.com -> create a project (or reuse one)
 * 2. Enable the "Google Calendar API"
 * 3. Create a Service Account -> generate a JSON key -> save it as
 *    google-service-account.json in this project root
 * 4. Create a dedicated Google Calendar for the property (don't use your
 *    personal one), then share it with the service account's email
 *    (found inside the JSON key as "client_email") with "Make changes to events" permission
 * 5. Copy that calendar's ID (Calendar Settings -> Integrate calendar -> Calendar ID)
 *    into GOOGLE_CALENDAR_ID in your .env
 */
export function getCalendarClient() {
  const keyPath = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH;

  if (!keyPath || !fs.existsSync(keyPath)) {
    throw new Error(
      `Google service account key not found at "${keyPath}". ` +
      `Set GOOGLE_SERVICE_ACCOUNT_KEY_PATH in .env and place the JSON key there.`
    );
  }

  const auth = new google.auth.GoogleAuth({
    keyFile: keyPath,
    scopes: ["https://www.googleapis.com/auth/calendar"],
  });

  return google.calendar({ version: "v3", auth });
}
