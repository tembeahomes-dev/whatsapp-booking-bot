import { google } from "googleapis";
import fs from "fs";
import "dotenv/config";

/**
 * Returns an authenticated Google Calendar client using a service account.
 *
 * Credentials can come from EITHER:
 * - GOOGLE_SERVICE_ACCOUNT_JSON: the full JSON key contents, pasted as one
 *   env var value (used on Render / other hosts with no persistent disk)
 * - GOOGLE_SERVICE_ACCOUNT_KEY_PATH: a path to the JSON key file on disk
 *   (used for local development)
 *
 * Setup (one-time):
 * 1. Go to console.cloud.google.com -> create a project (or reuse one)
 * 2. Enable the "Google Calendar API"
 * 3. Create a Service Account -> generate a JSON key
 * 4. Create a dedicated Google Calendar for the property (don't use your
 *    personal one), then share it with the service account's email
 *    (found inside the JSON key as "client_email") with "Make changes to events" permission
 * 5. Copy that calendar's ID (Calendar Settings -> Integrate calendar -> Calendar ID)
 *    into GOOGLE_CALENDAR_ID
 */
export function getCalendarClient() {
  const jsonEnv = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  const keyPath = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH;

  let authOptions;

  if (jsonEnv) {
    let credentials;
    try {
      credentials = JSON.parse(jsonEnv);
    } catch (err) {
      throw new Error(
        "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON. Make sure you pasted " +
        "the full, unmodified contents of the service account key file."
      );
    }
    authOptions = {
      credentials,
      scopes: ["https://www.googleapis.com/auth/calendar"],
    };
  } else if (keyPath && fs.existsSync(keyPath)) {
    authOptions = {
      keyFile: keyPath,
      scopes: ["https://www.googleapis.com/auth/calendar"],
    };
  } else {
    throw new Error(
      "No Google credentials found. Set GOOGLE_SERVICE_ACCOUNT_JSON (full key " +
      "contents, for hosted deploys) or GOOGLE_SERVICE_ACCOUNT_KEY_PATH " +
      "(a file path, for local dev)."
    );
  }

  const auth = new google.auth.GoogleAuth(authOptions);
  return google.calendar({ version: "v3", auth });
}
