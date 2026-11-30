"use client";

import { MAX_FILE_NAME_LENGTH, normalizeCsvFileName } from "@/lib/bank-csv/filename";

/** The standard name of the day, without ".csv". */
export function defaultFileName(isoToday: string): string {
  return `BANK_FORMAT_${isoToday}`;
}

/** True when the name is allowed. An empty name is not allowed here: the screen starts with the standard name. */
export function isFileNameValid(value: string): boolean {
  return normalizeCsvFileName(value).ok;
}

/** The name of the file that the person downloads. ".csv" is added by the app. */
export function FileNameField({
  value,
  onChange,
  today,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  today: string;
  disabled?: boolean;
}) {
  const result = normalizeCsvFileName(value);
  return (
    <div className="filename">
      <label className="field">
        <span className="muted">File name</span>
        <span className="filename-input">
          <input
            value={value}
            maxLength={MAX_FILE_NAME_LENGTH + 4}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            aria-label="File name"
            aria-invalid={!result.ok}
            spellCheck={false}
            autoComplete="off"
          />
          <span className="muted">.csv</span>
        </span>
      </label>
      <button type="button" className="link" disabled={disabled || value === defaultFileName(today)} onClick={() => onChange(defaultFileName(today))}>
        Use the standard name
      </button>
      {!result.ok ? <div className="bad small" role="alert">{result.message}</div> : <div className="muted small">The file is saved as {result.name}</div>}
    </div>
  );
}
