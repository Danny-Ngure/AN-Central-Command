// SMS gateway adapter.
//
// WHY AFRICA'S TALKING
// --------------------
// It is the established Kenyan gateway: direct routes to Safaricom and Airtel,
// alphanumeric sender IDs (so messages arrive from "ALFAYO" rather than a
// shortcode), delivery reports, and an inbound webhook that lets us honour
// STOP replies automatically. TalkSasa and the other resellers ride on the
// same networks but add a hop, and their delivery reporting is thinner - which
// matters when you need to prove what was delivered.
//
// Nothing here is Africa's Talking-specific above the `send` function, so
// swapping gateways means writing one more object with the same shape.
//
// CREDENTIALS
// -----------
// AT_API_KEY, AT_USERNAME and AT_SENDER_ID in apps/web/.env.local. Until they
// are set, isConfigured() is false and the UI refuses to dispatch rather than
// pretending to send. That is deliberate: a broadcast that silently no-ops
// looks identical to one that worked, and the campaign would find out when
// nobody turned up.

export interface SendResult {
  phone: string;
  ok: boolean;
  providerMessageId?: string;
  providerStatus?: string;
  error?: string;
  cost?: number;
}

export interface SmsProvider {
  readonly name: string;
  isConfigured(): boolean;
  /** Missing configuration, described for a human. */
  configHint(): string;
  send(messages: { phone: string; body: string }[]): Promise<SendResult[]>;
}

function env(key: string): string {
  return (process.env[key] ?? '').trim();
}

export const africasTalking: SmsProvider = {
  name: 'africastalking',

  isConfigured() {
    return Boolean(env('AT_API_KEY') && env('AT_USERNAME'));
  },

  configHint() {
    const missing: string[] = [];
    if (!env('AT_API_KEY')) missing.push('AT_API_KEY');
    if (!env('AT_USERNAME')) missing.push('AT_USERNAME');
    if (!env('AT_SENDER_ID')) missing.push('AT_SENDER_ID (optional, but messages show a shortcode without it)');
    return missing.join(', ');
  },

  async send(messages) {
    const apiKey = env('AT_API_KEY');
    const username = env('AT_USERNAME');
    const senderId = env('AT_SENDER_ID');
    const live = username !== 'sandbox';
    const url = live
      ? 'https://api.africastalking.com/version1/messaging'
      : 'https://api.sandbox.africastalking.com/version1/messaging';

    const results: SendResult[] = [];

    // Africa's Talking takes a comma-separated recipient list, but only one
    // body per call. Messages are therefore grouped by identical text: a
    // broadcast with no {{name}} becomes a single call, while a personalised
    // one is batched per distinct body. Batches are capped so one failure
    // cannot take down a whole 20,000-number send.
    const byBody = new Map<string, string[]>();
    for (const m of messages) {
      const list = byBody.get(m.body) ?? [];
      list.push(m.phone);
      byBody.set(m.body, list);
    }

    for (const [body, phones] of byBody) {
      for (let i = 0; i < phones.length; i += 100) {
        const chunk = phones.slice(i, i + 100);
        try {
          const form = new URLSearchParams({
            username,
            to: chunk.join(','),
            message: body,
          });
          if (senderId) form.set('from', senderId);

          const res = await fetch(url, {
            method: 'POST',
            headers: {
              apiKey,
              'Content-Type': 'application/x-www-form-urlencoded',
              Accept: 'application/json',
            },
            body: form,
          });

          if (!res.ok) {
            const text = await res.text();
            for (const p of chunk) {
              results.push({ phone: p, ok: false, error: `HTTP ${res.status}: ${text.slice(0, 160)}` });
            }
            continue;
          }

          const json = (await res.json()) as {
            SMSMessageData?: { Recipients?: { number: string; status: string; messageId: string; cost: string }[] };
          };
          const recipients = json.SMSMessageData?.Recipients ?? [];
          const byNumber = new Map(recipients.map((r) => [r.number, r]));

          for (const p of chunk) {
            const r = byNumber.get(p);
            if (!r) {
              // The gateway accepted the call but said nothing about this
              // number. Treat as failed rather than assume success - an
              // unreported number is one we cannot claim we delivered.
              results.push({ phone: p, ok: false, error: 'No delivery record returned for this number' });
              continue;
            }
            const ok = r.status === 'Success';
            results.push({
              phone: p,
              ok,
              providerMessageId: r.messageId,
              providerStatus: r.status,
              error: ok ? undefined : r.status,
              cost: Number((r.cost ?? '').replace(/[^0-9.]/g, '')) || undefined,
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          for (const p of chunk) results.push({ phone: p, ok: false, error: msg });
        }
      }
    }

    return results;
  },
};

export function getSmsProvider(): SmsProvider {
  return africasTalking;
}

// WhatsApp
// --------
// Bulk WhatsApp cannot be done from a normal number. Meta requires a WhatsApp
// Business API account through a BSP (360dialog, Twilio, or Africa's Talking's
// own WhatsApp product), every template approved in advance, and a 24-hour
// window rule: outside 24 hours of a person's last message to you, only an
// approved template may be sent. Approval runs 4-8 weeks.
//
// Until that exists, a WhatsApp broadcast here produces click-to-chat links -
// one tap per person, the text pre-filled. Slower, but it is what the campaign
// can actually do today, and it uses the team's own numbers rather than
// pretending a gateway exists.
export function whatsAppLink(phone: string, body: string): string {
  const digits = phone.replace(/^\+/, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(body)}`;
}

export const WHATSAPP_BULK_NOTE =
  'Bulk WhatsApp needs a WhatsApp Business API account through a provider such as 360dialog or Twilio, with each message template approved by Meta in advance. Approval typically takes 4-8 weeks. Until then this opens one chat at a time with the text filled in, sent from your own number.';
