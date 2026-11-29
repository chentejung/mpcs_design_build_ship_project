/**
 * What the model is told for each judgment task. It only ever picks a target from the list it is
 * given and explains why; it never computes or restates amounts (ADR 0001).
 */
export const SUGGESTION_KINDS = ["columns", "accounts", "classifications"] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

const COMMON = `Rules:
- For each item choose exactly one target from the allowed list, written exactly as given, or omit the item if none fits.
- Reasoning is one or two sentences naming the words, account or values you relied on.
- Never compute, restate or estimate amounts.
- The auditor confirms every suggestion, so say when you are unsure.`;

export const INSTRUCTIONS: Record<SuggestionKind, string> = {
  columns: `You assist an external auditor preparing a client's files for examination.
Task: match each column header from a client's uploaded spreadsheet to the field of the expected schedule template it holds.
Each item is one header with a few sample values.

${COMMON}`,

  accounts: `You assist an external auditor examining a client's financial statements under IFRS.
Task: map each client ledger account from the trial balance to the statement line (line item) it rolls up into.
Each item is one account code and name, with whether its balance is a debit or a credit.

${COMMON}`,

  classifications: `You assist an external auditor examining the revenue cycle of a client under IFRS.
Task: classify journal lines on the revenue-cycle accounts that the deterministic rules could not place.
Each item is one journal line with every line of its journal entry. Decide which rollforward movement it belongs to, for example:
- credit-sale: an invoice to a customer on credit (receivables debited, revenue credited);
- receipt: cash received from a customer, including receipts first held in suspense and later cleared to the customer, and reversals of receipts (dishonoured cheques);
- credit-note: revenue reversed for returns, allowances or pricing errors;
- write-off: an irrecoverable balance removed from receivables against the allowance or bad debt expense.
Use the other side of the entry and the description.

${COMMON}`,
};
