"use client";

import { useId, useState } from "react";
import { fileButtonClass, inputClass } from "./ui";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** The browser's own validation messages follow its language; these are always English. */
export function englishMessage(el: Field): string {
  const v = el.validity;
  const input = el as HTMLInputElement;
  if (v.valueMissing) return el instanceof HTMLSelectElement ? "Choose an option." : input.type === "file" ? "Choose a file." : "Fill in this field.";
  if (v.typeMismatch) return input.type === "email" ? "Enter an email address, for example name@firm.com." : "Enter a valid value.";
  if (v.patternMismatch) return el.title || "Use the format shown.";
  if (v.badInput) return "Enter a number.";
  if (v.rangeUnderflow) return `Enter ${input.min} or more.`;
  if (v.rangeOverflow) return `Enter ${input.max} or less.`;
  if (v.stepMismatch) return input.step === "0.01" ? "Use at most two decimal places." : `Use steps of ${input.step}.`;
  if (v.tooShort) return `Use at least ${input.minLength} characters.`;
  if (v.tooLong) return `Use at most ${input.maxLength} characters.`;
  return "Check this field.";
}

/** Spread onto any input, select or textarea so its validation message is in English. */
export const english = {
  onInvalid: (e: React.FormEvent<Field>) => {
    const el = e.currentTarget;
    el.setCustomValidity("");
    if (!el.validity.valid) el.setCustomValidity(englishMessage(el));
  },
  onInput: (e: React.FormEvent<Field>) => e.currentTarget.setCustomValidity(""),
  onChange: (e: React.ChangeEvent<Field>) => e.currentTarget.setCustomValidity(""),
};

export function LabeledInput(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const { label, hint, onChange, ...input } = props;
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-slate-900">{label}</span>
      <input
        {...input}
        onInvalid={english.onInvalid}
        onInput={english.onInput}
        onChange={(e) => {
          e.currentTarget.setCustomValidity("");
          onChange?.(e);
        }}
        className={inputClass}
      />
      {hint && <span className="text-xs text-slate-600">{hint}</span>}
    </label>
  );
}

/**
 * An accessible file chooser in English: the native input (whose button and "No file chosen" text
 * follow the browser's language) is visually hidden, and a styled label opens it.
 */
export function FileChooser({
  name,
  multiple,
  accept,
  disabled,
  files,
  onFiles,
  describedBy,
}: {
  name: string;
  multiple?: boolean;
  accept: string;
  disabled?: boolean;
  /** The chosen files' names, controlled by the form so it can clear them after an upload. */
  files: string[];
  onFiles: (names: string[]) => void;
  describedBy?: string;
}) {
  const id = useId();
  const [inputKey, setInputKey] = useState(0);
  // A cleared list (after an upload) also clears the native input, so the same file can be chosen again.
  const [lastCount, setLastCount] = useState(files.length);
  if (files.length !== lastCount) {
    setLastCount(files.length);
    if (files.length === 0) setInputKey((k) => k + 1);
  }
  const label = multiple ? "Choose files" : "Choose file";
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <input
        key={inputKey}
        id={id}
        type="file"
        name={name}
        multiple={multiple}
        accept={accept}
        disabled={disabled}
        aria-describedby={describedBy ? `${id}-chosen ${describedBy}` : `${id}-chosen`}
        className="peer sr-only"
        onChange={(e) => onFiles([...(e.currentTarget.files ?? [])].map((f) => f.name))}
      />
      <label htmlFor={id} className={fileButtonClass}>
        <span aria-hidden="true">+</span>
        {label}
      </label>
      <span id={`${id}-chosen`} aria-live="polite" className={`min-w-0 truncate text-sm ${files.length ? "font-medium text-slate-900" : "text-slate-600"}`}>
        {files.length === 0 ? "No file chosen" : files.length === 1 ? files[0] : `${files.length} files chosen: ${files.join(", ")}`}
      </span>
    </div>
  );
}
