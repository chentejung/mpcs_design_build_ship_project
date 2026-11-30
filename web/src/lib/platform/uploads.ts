import type { SlotTemplate } from "@/lib/engine";

/**
 * One upload's limit. Files go through a server action, whose request body is capped at 4 MB
 * (`serverActions.bodySizeLimit` in next.config.ts; Vercel caps bodies at 4.5 MB); a little is left
 * for the form's own encoding.
 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024 - 32 * 1024;

/** The file extensions a slot accepts: additional resources take spreadsheets, Word documents and PDFs. */
export function acceptedExtensions(t: Pick<SlotTemplate, "format">): string[] {
  return t.format === "any" ? ["xlsx", "docx", "pdf"] : [t.format];
}

/** For the file input's `accept` attribute. */
export const acceptAttribute = (t: Pick<SlotTemplate, "format">) => acceptedExtensions(t).map((e) => `.${e}`).join(",");

/** "a .xlsx", "a .xlsx, .docx or .pdf" */
export function formatText(t: Pick<SlotTemplate, "format">) {
  const exts = acceptedExtensions(t).map((e) => `.${e}`);
  return exts.length === 1 ? exts[0] : `${exts.slice(0, -1).join(", ")} or ${exts[exts.length - 1]}`;
}

/** Why an upload can't go ahead, in English, or null when it can. Checked in the browser and again on the server. */
export function uploadProblem(t: Pick<SlotTemplate, "format" | "label" | "multiple">, files: { name: string; size: number }[]): string | null {
  if (!files.length) return "Choose a file first.";
  if (!t.multiple && files.length > 1) return `${t.label} takes one file.`;
  const exts = acceptedExtensions(t);
  const wrong = files.find((f) => !exts.some((e) => f.name.toLowerCase().endsWith(`.${e}`)));
  if (wrong) return `${wrong.name} isn't a ${formatText(t)} file.`;
  const empty = files.find((f) => f.size === 0);
  if (empty) return `${empty.name} is empty.`;
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > MAX_UPLOAD_BYTES) {
    const mb = (total / (1024 * 1024)).toFixed(1);
    return files.length > 1 ? `These files come to ${mb} MB; one upload can be at most 4 MB. Upload them in smaller groups.` : `${files[0].name} is ${mb} MB; one upload can be at most 4 MB.`;
  }
  return null;
}
