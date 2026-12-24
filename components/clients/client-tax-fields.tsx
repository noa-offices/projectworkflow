import { EMIRATES, LEGAL_REGISTRATION_TYPES } from "@/lib/invoices/tax-invoice";

export type ClientTaxValues = {
  trn: string;
  emirate_code: string;
  legal_registration_type: string;
  legal_registration_number: string;
  legal_registration_authority: string;
};

const inputClass = "mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10";

/** Buyer details a tax invoice needs. All optional. Pass values and onChange for a controlled form; leave both out inside a plain form. */
export function ClientTaxFields({ values, onChange }: {
  values?: ClientTaxValues;
  onChange?: (key: keyof ClientTaxValues, value: string) => void;
}) {
  const bind = (key: keyof ClientTaxValues) => ({
    name: key,
    className: inputClass,
    ...(values && onChange
      ? { value: values[key], onChange: (event: { target: { value: string } }) => onChange(key, event.target.value) }
      : { defaultValue: "" }),
  });
  const typed = values?.legal_registration_type;

  return (
    <fieldset className="grid gap-3 rounded-md border border-zinc-200 p-3 sm:col-span-2 sm:grid-cols-2 xl:col-span-3">
      <legend className="px-1 text-xs font-semibold text-zinc-700">Tax details (for tax invoice)</legend>
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">TRN</span>
        <input {...bind("trn")} />
      </label>
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Emirate</span>
        <select {...bind("emirate_code")}>
          <option value="">Not set</option>
          {EMIRATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Legal registration type</span>
        <select {...bind("legal_registration_type")}>
          <option value="">Select type</option>
          {LEGAL_REGISTRATION_TYPES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          {/* Keeps a value typed before this was a list. */}
          {typed && !LEGAL_REGISTRATION_TYPES.some(([code]) => code === typed) ? <option value={typed}>{typed} (typed earlier)</option> : null}
        </select>
      </label>
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Legal registration number</span>
        <input {...bind("legal_registration_number")} />
      </label>
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Legal registration authority</span>
        <input {...bind("legal_registration_authority")} />
      </label>
    </fieldset>
  );
}
