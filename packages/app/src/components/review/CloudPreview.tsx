import { useId, useState, type Dispatch } from 'react';
import { Cloud } from 'lucide-react';
import type { Leak, Receipt } from '@envoy/core';
import { TaggedText } from '@envoy/ui';
import type { SessionAction } from '../../app/session';
import { hideLeaks, leakContext } from './hide-leaks';

const LEAK_LABEL: Record<string, string> = {
  IBAN: 'a bank account (IBAN)',
  ACCOUNT: 'an account or ID number',
  NATIONAL_ID: 'a national ID',
  PHONE: 'a phone number',
  EMAIL: 'an email address',
  CARD: 'a card number',
  MONEY: 'a private amount',
  DATE: 'a date',
  PERSON: 'a name',
  ADDRESS: 'an address',
  ORG: 'an organisation',
  SECRET: 'a password, key or token',
  CUSTOM: 'something one of your rules protects',
};

interface Props {
  outbound: string;
  guard: { ok: boolean; leaks: Leak[] };
  receipt: Receipt;
  edited: boolean;
  sending: boolean;
  dispatch: Dispatch<SessionAction>;
  onApprove: () => void;
  /** Label of the main action (default "Approve and send"). */
  approveLabel?: string;
}

const VIA_LABEL: Record<string, string> = {
  words: ', written in words',
  split: ', split across lines',
  reversed: ', written backwards',
  encoded: ', encoded',
};

export function CloudPreview({
  outbound,
  guard,
  receipt,
  edited,
  sending,
  dispatch,
  onApprove,
  approveLabel = 'Approve and send',
}: Props) {
  const [editing, setEditing] = useState(false);
  const titleId = useId();
  const boxId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3.5 rounded-card border-2 border-cloud bg-surface p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 id={titleId} className="m-0 text-lg font-bold">
          What the cloud will see
        </h2>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-cloud-tint px-2.5 py-0.5 text-[13px] font-semibold text-cloud-on-tint">
          <Cloud size={14} strokeWidth={2} aria-hidden="true" />
          {sending ? 'Sending…' : 'Waiting for your approval'}
        </span>
      </div>

      {editing ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={boxId} className="text-sm font-semibold">
            Excerpt to send (checked again as you type)
          </label>
          <textarea
            id={boxId}
            rows={10}
            value={outbound}
            onChange={(e) => dispatch({ type: 'EDIT_OUTBOUND', text: e.target.value })}
            className="rounded-[10px] border border-line bg-paper p-4 font-mono text-sm leading-relaxed text-ink"
          />
        </div>
      ) : (
        <div className="max-h-[420px] overflow-auto rounded-[10px] bg-paper p-4 font-mono text-sm leading-[1.75] whitespace-pre-wrap text-ink">
          <TaggedText text={outbound} />
        </div>
      )}

      {!guard.ok && (
        <div role="alert" className="flex flex-col gap-2.5 rounded-[10px] bg-danger-tint px-4 py-3 text-sm text-danger">
          <p className="m-0">
            <strong>Blocked before sending.</strong> The excerpt still contains{' '}
            {guard.leaks.length === 1 ? 'this detail' : `these ${guard.leaks.length} details`}, which
            Envoy hasn't masked yet:
          </p>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {guard.leaks.slice(0, 5).map((l, i) => {
              const c = leakContext(outbound, l);
              return (
                <li key={i} className="rounded-md bg-paper/70 px-2.5 py-1.5 text-ink">
                  <span className="font-semibold text-danger">
                    {l.unreadable
                      ? "Encoded text Envoy can't read"
                      : (LEAK_LABEL[l.type] ?? 'a personal detail').replace(/^./, (x) => x.toUpperCase())}
                    {l.via && !l.unreadable ? VIA_LABEL[l.via] : ''}:
                  </span>{' '}
                  <span className="font-mono text-[13px] break-all">
                    {c.before}
                    <mark className="rounded bg-danger px-1 text-paper">{c.value}</mark>
                    {c.after}
                  </span>
                </li>
              );
            })}
          </ul>
          {guard.leaks.length > 5 && (
            <p className="m-0">and {guard.leaks.length - 5} more.</p>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                dispatch({ type: 'EDIT_OUTBOUND', text: hideLeaks(outbound, guard.leaks) })
              }
              className="min-h-10 rounded-control bg-danger px-3.5 py-2 font-semibold text-paper"
            >
              {guard.leaks.length === 1 ? 'Hide it' : 'Hide them all'}
            </button>
            <span className="text-[13px]">
              Replaces {guard.leaks.length === 1 ? 'it' : 'them'} with [HIDDEN], or use{' '}
              <b>Edit excerpt</b> to change the text yourself.
            </span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-[10px] bg-cloud-tint/60 p-3">
          <div className="text-2xl font-bold text-cloud-on-tint">
            {receipt.clausesSent} {receipt.clausesSent === 1 ? 'clause' : 'clauses'}
          </div>
          <div className="text-[13px] text-muted">shared, out of {receipt.pagesTotal} pages</div>
        </div>
        <div className="rounded-[10px] bg-device-tint p-3">
          <div className="text-2xl font-bold text-device-on-tint">
            {receipt.sharedByUser} {receipt.sharedByUser === 1 ? 'identity' : 'identities'}
          </div>
          <div className="text-[13px] text-muted">leave your device</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2.5">
        <button
          onClick={onApprove}
          disabled={!guard.ok || sending}
          className="min-h-12 flex-[1_1_160px] rounded-control bg-ink px-4 py-3 font-semibold text-paper disabled:cursor-not-allowed disabled:opacity-40"
        >
          {approveLabel}
        </button>
        <button
          onClick={() => setEditing(!editing)}
          aria-pressed={editing}
          className="min-h-12 flex-[1_1_120px] rounded-control border border-line bg-surface px-4 py-3 font-semibold"
        >
          {editing ? 'Done editing' : 'Edit excerpt'}
        </button>
      </div>
      {edited && !editing && (
        <p className="m-0 text-[13px] text-muted-2">
          You edited this excerpt by hand. Changing a highlight resets it.
        </p>
      )}
    </section>
  );
}
