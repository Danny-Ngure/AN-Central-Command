'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

// Dispatch control.
//
// The server sends in batches of 200 - a serverless request will not survive
// 20,000 sends, and a half-finished broadcast with no record of where it
// stopped is worse than one that never started. This loops the endpoint until
// `remaining` reaches zero, showing progress as it goes. Because only rows
// still 'queued' are picked up, an interrupted run is simply resumed.

interface Props {
  broadcastId: string;
  channel: string;
  status: string;
  total: number;
  sent: number;
  failed: number;
}

export function SendPanel({ broadcastId, channel, status, total, sent, failed }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ sent, failed, remaining: total - sent - failed });
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const finished = status === 'sent' || progress.remaining === 0;

  async function run() {
    setBusy(true);
    setError(null);
    try {
      // Keep calling until the server says nothing is queued. The guard on
      // `loops` stops a server bug from spinning this forever.
      for (let loops = 0; loops < 500; loops += 1) {
        const res = await fetch(`/api/messages/${broadcastId}/send`, { method: 'POST' });
        const body = await res.json();
        if (!body.success) {
          setError(body.error?.message ?? 'Sending failed.');
          break;
        }
        setProgress({
          sent: body.data.sent,
          failed: body.data.failed,
          remaining: body.data.remaining,
        });
        if (body.data.remaining === 0) break;
      }
      router.refresh();
    } catch {
      setError('Lost contact with the server. Nothing further was sent; press send again to carry on from where it stopped.');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  if (channel === 'whatsapp') {
    return (
      <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4 space-y-1">
        <div className="text-sm font-bold text-brand-textActive">Send these on WhatsApp</div>
        <p className="text-[12px] text-brand-textBody leading-relaxed">
          Use the WhatsApp button on each row below. The chat opens with the message already
          written, from your own number &mdash; you just press send. {total.toLocaleString()} chats
          in this list.
        </p>
        <p className="text-[11px] text-brand-textMuted leading-relaxed pt-1">
          Sending to everyone at once instead needs a WhatsApp Business API account through a
          provider such as 360dialog or Twilio, with each template approved by Meta in advance.
          Approval typically runs 4&ndash;8 weeks.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-brand-border bg-brand-cardBg p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <Stat label="Recipients" value={total} />
        <Stat label="Sent" value={progress.sent} tone="text-emerald-600" />
        <Stat label="Failed" value={progress.failed} tone="text-rose-600" />
        <Stat label="Waiting" value={progress.remaining} />
      </div>

      {total > 0 && (
        <div className="h-2 w-full rounded-full bg-brand-cardBgHeavy overflow-hidden">
          <div
            className="h-full bg-brand-burnt transition-all"
            style={{ width: `${Math.round(((progress.sent + progress.failed) / total) * 100)}%` }}
          />
        </div>
      )}

      {error && (
        <div className="text-sm text-brand-danger bg-brand-danger/10 border border-brand-danger/30 rounded-lg px-3 py-2">
          {error}
        </div>
      )}

      {finished ? (
        <p className="text-sm font-semibold text-emerald-600">
          Finished &mdash; {progress.sent.toLocaleString()} sent
          {progress.failed > 0 && `, ${progress.failed.toLocaleString()} failed`}.
        </p>
      ) : confirming ? (
        <div className="rounded-lg border border-brand-rust/40 bg-brand-rust/5 p-3 space-y-2">
          <p className="text-sm font-semibold text-brand-textActive">
            Send to {progress.remaining.toLocaleString()} people now?
          </p>
          <p className="text-[11px] text-brand-textMuted">
            This costs real money and cannot be recalled once a message leaves the gateway.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={run}
              disabled={busy}
              className="min-h-[44px] rounded-lg bg-brand-rust px-5 text-sm font-bold uppercase tracking-wider text-white hover:bg-brand-burnt disabled:opacity-50"
            >
              {busy ? 'Sending…' : 'Yes, send now'}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="min-h-[44px] rounded-lg border border-brand-border px-5 text-sm font-bold uppercase tracking-wider text-brand-textActive hover:border-brand-burnt"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="min-h-[48px] rounded-lg bg-brand-burnt px-6 text-sm font-bold uppercase tracking-wider text-white hover:bg-brand-rust"
        >
          Send {progress.remaining.toLocaleString()} messages
        </button>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-brand-textMuted">{label}</div>
      <div className={`text-xl font-black tabular-nums ${tone ?? 'text-brand-textActive'}`}>
        {value.toLocaleString()}
      </div>
    </div>
  );
}
