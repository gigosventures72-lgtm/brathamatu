import { Delete } from "lucide-react";

interface PosNumPadProps {
  title: string;
  value: string;
  onKey: (key: string) => void;
  onCancel: () => void;
  onDone: () => void;
  doneDisabled?: boolean;
  decimalAllowed?: boolean;
  quickPicks?: number[];
  onPick?: (value: string) => void;
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"] as const;

export function PosNumPad({
  title,
  value,
  onKey,
  onCancel,
  onDone,
  doneDisabled,
  decimalAllowed = true,
  quickPicks,
  onPick,
}: PosNumPadProps) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      {quickPicks && quickPicks.length > 0 && onPick && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {quickPicks.map((pick) => (
            <button
              key={pick}
              type="button"
              onClick={() => onPick(String(pick))}
              className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 transition hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              {pick}
            </button>
          ))}
        </div>
      )}
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="truncate text-xs font-semibold uppercase tracking-wide text-slate-500">
          {title}
        </p>
        <p className="rounded-lg bg-slate-900 px-3 py-1 font-mono text-lg font-bold text-amber-300">
          {value === "" ? "0" : value}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {KEYS.map((key) => (
          <button
            key={key}
            type="button"
            aria-label={key === "back" ? "Backspace" : key === "." ? "Decimal point" : key}
            disabled={key === "." && !decimalAllowed}
            onClick={() => onKey(key)}
            className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-lg font-semibold text-slate-800 transition hover:bg-slate-100 active:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {key === "back" ? <Delete className="h-5 w-5" aria-hidden="true" /> : key}
          </button>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-11 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-600 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-amber-500"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onDone}
          disabled={doneDisabled}
          className="h-11 rounded-xl bg-amber-500 text-sm font-bold text-slate-900 transition hover:bg-amber-400 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-amber-600"
        >
          Done
        </button>
      </div>
    </div>
  );
}
