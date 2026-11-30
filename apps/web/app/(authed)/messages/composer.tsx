'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AUDIENCE_LABELS, smsSegments, type AudienceSource } from '@/lib/audience';

// Compose a broadcast.
//
// The count is resolved against the database as the filters change, never
// guessed in the browser. Someone about to text thousands of people needs the
// real number in front of them, and the real text the first few will receive -
// including what {{name}} resolves to for a row with no name on it.

interface Props {
  wards: string[];
  communities: string[];
  siteTypes: string[];
  counts: Record<string, number>;
  smsReady: boolean;
}

interface SampleRow {
  name: string | null;
  phone: string;
  wardName: string | null;
  preview: string | null;
}

const SOURCES = Object.keys(AUDIENCE_LABELS) as AudienceSource[];

export function Composer({ wards, communities, siteTypes, counts, smsReady }: Props) {
  const router = useRouter();

  const [channel, setChannel] = useState<'sms' | 'whatsapp'>('sms');
  const [source, setSource] = useState<AudienceSource>('team');
  const [ward, setWard] = useState('');
  const [community, setCommunity] = useState('');
  const [siteType, setSiteType] = useState('');
  const [title, setTitle] = useState('');
  const [template, setTemplate] = useState(
    'Hi {{name}}, this is the team of Hon Alfayo Nelson in {{ward}}. ',
  );

  const [total, setTotal] = useState<number | null>(null);
  const [sample, setSample] = useState<SampleRow[]>([]);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const filter = {
    source,
    ward: ward || null,
    community: community || null,
    siteType: siteType || null,
  };

  // Re-count whenever the audience or the text changes. Debounced so typing a
  // message does not fire a query per keystroke.
  useEffect(() => {
    let cancelled = false;
    setChecking(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/messages/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filter, template }),
        });
        const body = await res.json();
        if (cancelled) return;
        if (body.success) {
          setTotal(body.data.total);
          setSample(body.data.sample ?? []);
          setError(null);
        } else {
          setError(body.error?.message ?? 'Could not work out the audience.');
        }
      } catch {
        if (!cancelled) setError('Could not reach the server.');
      } finally {
        if (!cancelled) setChecking(false);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, ward, community, siteType, template]);

  const seg = smsSegments(template);
  const estimatedSegments = (total ?? 0) * seg.segments;

  async function build() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await fetch('/api/messages/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, channel, template, filter }),
      });
      const body = await res.json();
      if (body.success) {
        setDone(body.data.broadcastId);
        router.push(`/messages/${body.data.broadcastId}`);
        router.refresh();
      } else {
        setError(body.error?.message ?? 'Could not build the list.');
      }
    } catch {
      setError('Could not reach the server.');
    } finally {
      setBusy(false);
    }
  }

  const canBuild = Boolean(title.trim() && template.trim() && (total ?? 0) > 0 && !busy);

  return (
    <section className="rounded-xl border border-brand-border bg-brand-cardBg p-4 space-y-4">
      <h2 className="text-sm font-bold uppercase tracking-wider text-brand-textMuted">
        New broadcast
      </h2>

      {/* Channel */}
      <div className="flex gap-2">
        {(['sms', 'whatsapp'] as const).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setChannel(c)}
            className={[
              'min-h-[44px] rounded-lg px-4 text-xs font-bold uppercase tracking-wider border transition',
              channel === c
                ? 'bg-brand-burnt text-white border-brand-burnt'
                : 'border-brand-border text-brand-textActive hover:border-brand-burnt',
            ].join(' ')}
          >
            {c === 'sms' ? 'SMS' : 'WhatsApp'}
          </button>
        ))}
      </div>

      {channel === 'whatsapp' && (
        <p className="text-[11px] leading-relaxed text-brand-textMuted bg-brand-cardBgHeavy/50 rounded-lg p-3">
          WhatsApp sends one chat at a time from your own number, with the text filled in.
          Building the list here gives you a tap-through sheet. Sending to everyone at once
          needs a WhatsApp Business account through a provider such as 360dialog or Twilio,
          with each template approved by Meta in advance &mdash; that approval runs 4&ndash;8 weeks.
        </p>
      )}

      {/* Audience */}
      <div className="space-y-2">
        <label className="text-[10px] font-bold uppercase tracking-wider text-brand-textMuted block">
          Who gets it
        </label>
        <div className="flex flex-wrap gap-2">
          {SOURCES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => { setSource(s); setWard(''); setCommunity(''); setSiteType(''); }}
              className={[
                'min-h-[44px] rounded-lg px-3 text-xs font-semibold border transition text-left',
                source === s
                  ? 'bg-brand-teal/15 border-brand-teal text-brand-teal'
                  : 'border-brand-border text-brand-textActive hover:border-brand-teal',
              ].join(' ')}
            >
              {AUDIENCE_LABELS[s]}
              <span className="block text-[10px] font-normal opacity-70">
                {(counts[s] ?? 0).toLocaleString()} numbers
              </span>
            </button>
          ))}
        </div>

        <div className="grid sm:grid-cols-3 gap-2 pt-1">
          {source !== 'community' && (
            <Select label="Ward" value={ward} onChange={setWard} options={wards} allLabel="All five wards" />
          )}
          {source === 'community' && (
            <Select label="Community" value={community} onChange={setCommunity} options={communities} allLabel="All communities" />
          )}
          {source === 'site_contacts' && (
            <Select label="Site type" value={siteType} onChange={setSiteType} options={siteTypes} allLabel="All site types" />
          )}
        </div>
      </div>

      {/* Message */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="space-y-2">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-brand-textMuted block mb-1">
              Name this broadcast
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Kongowea rally reminder"
              className="w-full min-h-[44px] bg-brand-field border border-brand-border rounded-lg px-3 text-sm text-brand-textActive focus:outline-none focus:border-brand-burnt"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-brand-textMuted block mb-1">
              Message
            </label>
            <textarea
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              rows={5}
              className="w-full bg-brand-field border border-brand-border rounded-lg px-3 py-2 text-sm text-brand-textActive focus:outline-none focus:border-brand-burnt"
            />
            <div className="flex items-center justify-between mt-1 text-[10px] text-brand-textMuted">
              <span>
                <code className="font-mono bg-black/5 px-1 rounded">{'{{name}}'}</code> and{' '}
                <code className="font-mono bg-black/5 px-1 rounded">{'{{ward}}'}</code> are filled in per person
              </span>
              {channel === 'sms' && (
                <span className={seg.segments > 1 ? 'text-brand-rust font-semibold' : ''}>
                  {seg.chars} chars &middot; {seg.segments} SMS{seg.segments === 1 ? '' : 's'} each
                  {seg.unicode ? ' (unicode)' : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Live audience + preview */}
        <div className="rounded-lg border border-brand-border bg-brand-cardBgHeavy/40 p-3 space-y-2">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-brand-burnt tabular-nums">
              {checking ? '…' : (total ?? 0).toLocaleString()}
            </span>
            <span className="text-xs text-brand-textMuted">people will receive this</span>
          </div>
          {channel === 'sms' && (total ?? 0) > 0 && (
            <p className="text-[11px] text-brand-textMuted">
              About <b>{estimatedSegments.toLocaleString()}</b> SMS segments in total
              {seg.segments > 1 && ' — your message is over one segment, so each person costs more than one SMS'}.
            </p>
          )}
          <div className="space-y-1.5 pt-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-brand-textMuted">
              What the first few will get
            </div>
            {sample.length === 0 ? (
              <p className="text-[11px] text-brand-textMuted italic">
                {checking ? 'Checking…' : 'Nobody in this audience has a usable number.'}
              </p>
            ) : (
              sample.map((s) => (
                <div key={s.phone} className="text-[11px] border-b border-brand-border/40 last:border-0 pb-1.5">
                  <span className="font-mono font-semibold text-brand-textActive">{s.phone}</span>
                  {s.name && <span className="text-brand-textMuted"> &middot; {s.name}</span>}
                  <div className="text-brand-textBody">{s.preview}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="text-sm text-brand-danger bg-brand-danger/10 border border-brand-danger/30 rounded-lg px-3 py-2">
          {error}
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={build}
          disabled={!canBuild}
          className="min-h-[48px] rounded-lg bg-brand-burnt px-6 text-sm font-bold uppercase tracking-wider text-white transition hover:bg-brand-rust disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {busy ? 'Building list…' : 'Build recipient list'}
        </button>
        <span className="text-[11px] text-brand-textMuted">
          This only builds and saves the list. You review it on the next screen, then send.
          {!smsReady && channel === 'sms' && ' No gateway is connected yet, so nothing can go out.'}
        </span>
      </div>
    </section>
  );
}

function Select({
  label, value, onChange, options, allLabel,
}: { label: string; value: string; onChange: (v: string) => void; options: string[]; allLabel: string }) {
  return (
    <div>
      <label className="text-[10px] font-bold uppercase tracking-wider text-brand-textMuted block mb-1">
        {label}
      </label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-h-[44px] bg-brand-field border border-brand-border rounded-lg px-3 text-sm text-brand-textActive focus:outline-none focus:border-brand-burnt"
      >
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>
        ))}
      </select>
    </div>
  );
}
