import { PendingSubmitButton } from "@/components/pending-submit-button";
import { INVOICE_SETTINGS_FIELDS } from "@/lib/invoices/tax-invoice";
import { saveTaxInvoiceSettings } from "@/lib/invoices/tax-invoice-actions";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";

const INPUT = "mt-1 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-800 outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10";

/** Bank details and footer printed on tax invoices. System owner and admin manager only. */
export async function TaxInvoiceSettingsCard({ trn }: { trn?: string | null }) {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase.from("tax_invoice_settings").select("*").maybeSingle<Record<string, string | null>>();
  if (error) console.error("TAX INVOICE SETTINGS READ ERROR", error.message);

  return (
    <section className="mt-5 rounded-lg border border-zinc-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-zinc-950">Tax invoice settings</h2>
      <p className="mt-2 text-sm leading-6 text-zinc-500">
        Printed on tax invoices. Each finalised invoice keeps its own copy, so later changes do not alter it.
      </p>
      <p className="mt-2 text-sm text-zinc-700">
        Company TRN: <span className="font-semibold">{trn?.trim() || "Not set"}</span> (edit it under Company Profile above).
      </p>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-red-800">Could not load the saved settings. Reload before editing.</p>
      ) : (
        <form action={saveTaxInvoiceSettings} className="mt-4 grid gap-4 md:grid-cols-2">
          {INVOICE_SETTINGS_FIELDS.map(([name, label]) => (
            <label key={name} className={name === "footer_text" ? "block md:col-span-2" : "block"}>
              <span className="text-xs font-semibold uppercase text-zinc-500">{label}</span>
              {name === "footer_text" ? (
                <textarea name={name} required rows={4} defaultValue={data?.[name] ?? ""} className={`${INPUT} py-2`} />
              ) : (
                <input name={name} required defaultValue={data?.[name] ?? ""} className={`${INPUT} h-10`} />
              )}
            </label>
          ))}
          <div className="flex justify-end md:col-span-2">
            <PendingSubmitButton className="rounded-md bg-emerald-900 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800" pendingLabel="Saving invoice settings...">
              Save invoice settings
            </PendingSubmitButton>
          </div>
        </form>
      )}
    </section>
  );
}
