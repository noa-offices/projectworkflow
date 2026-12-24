/** Decides what the "Create new quotation" form takes from the selected client. */

export type ClientAutofillSource = {
  company_name: string;
  contact_person?: string | null;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  address?: string | null;
};

const FIELDS = [
  { name: "contact_name", column: "contact_person", label: "contact" },
  { name: "contact_phone", column: "phone", label: "phone" },
  { name: "contact_email", column: "email", label: "email" },
  { name: "location", column: "city", label: "location" },
  { name: "project_address", column: "address", label: "project address" },
] as const;

export type ClientAutofillField = (typeof FIELDS)[number]["name"];
export type ClientAutofillValues = Partial<Record<ClientAutofillField, string>>;

export const CLIENT_AUTOFILL_FIELDS: ClientAutofillField[] = FIELDS.map((field) => field.name);

const NO_DETAILS_MESSAGE =
  "This client has no saved contact details. Please type them in, or add them on the Clients page.";

/**
 * `values` is what the form holds now and `autofilled` what an earlier run put
 * there. A field may be written only if it is blank or still holds that earlier
 * value; anything else belongs to the user.
 */
export function planClientAutofill({
  client,
  values,
  autofilled,
}: {
  client: ClientAutofillSource | null;
  values: ClientAutofillValues;
  autofilled: ClientAutofillValues;
}) {
  const writes: ClientAutofillValues = {};
  const nextAutofilled: ClientAutofillValues = {};
  const filled: string[] = [];

  for (const { name, column, label } of FIELDS) {
    const current = values[name] ?? "";
    const ours = autofilled[name] !== undefined && autofilled[name] === current;
    if (!ours && current.trim()) continue;

    const saved = client?.[column]?.trim() ?? "";
    if (saved) {
      writes[name] = saved;
      nextAutofilled[name] = saved;
      filled.push(label);
    } else if (ours) {
      // The previous client's value must not stay on another client's quotation.
      writes[name] = "";
    }
  }

  let message: string | null = null;
  if (client && filled.length) {
    message = `Filled from client "${client.company_name}": ${filled.join(", ")}. You can edit any of these.`;
  } else if (client && !FIELDS.some(({ column }) => client[column]?.trim())) {
    message = NO_DETAILS_MESSAGE;
  }

  return { writes, autofilled: nextAutofilled, message };
}
