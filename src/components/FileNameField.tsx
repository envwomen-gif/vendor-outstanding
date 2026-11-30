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
  standardName,
  compact,
  resetLabel = "Use the standard name",
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  today: string;
  /** The standard name of this screen. It is the name of the day when left out. */
  standardName?: string;
  /** Smaller layout for the action bar, next to the download button. */
  compact?: boolean;
  /** Text of the button that puts the standard name back. */
  resetLabel?: string;
  disabled?: boolean;
}) {
  const standard = standardName && standardName !== "" ? standardName : defaultFileName(today);
  const result = normalizeCsvFileName(value);
  return (
    <div className={compact ? "filename compact" : "filename"}>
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
      <button type="button" className="link" disabled={disabled || value === standard} onClick={() => onChange(standard)}>
        {resetLabel}
      </button>
      {!result.ok ? <div className="bad small" role="alert">{result.message}</div> : <div className="muted small">The file is saved as {result.name}</div>}
    </div>
  );
}
