import "dotenv/config";

const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN;
const PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;
const GRAPH_VERSION = "v21.0";

/** Sends a plain text WhatsApp message to a guest. */
export async function sendWhatsAppMessage(to, text) {
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    throw new Error(
      "WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID must be set to send messages."
    );
  }

  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${PHONE_NUMBER_ID}/messages`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { body: text },
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    console.error("WhatsApp send error:", JSON.stringify(data));
    throw new Error(`Failed to send WhatsApp message: ${JSON.stringify(data)}`);
  }
  return data;
}

/**
 * Extracts the first incoming text message from a webhook payload, if any.
 * Returns null if the payload isn't a guest text message (e.g. it's a
 * delivery/read status update, which WhatsApp also sends to the same webhook).
 */
export function extractIncomingMessage(body) {
  try {
    const entry = body.entry?.[0];
    const change = entry?.changes?.[0];
    const value = change?.value;
    const message = value?.messages?.[0];
    if (!message) return null;

    return {
      from: message.from, // guest's phone number, e.g. "254712345678"
      id: message.id,
      timestamp: message.timestamp,
      text: message.text?.body?.trim() || "",
      type: message.type,
    };
  } catch (err) {
    return null;
  }
}
