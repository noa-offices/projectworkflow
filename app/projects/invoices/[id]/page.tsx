import Link from "next/link";
import { notFound } from "next/navigation";
import { ErpAppShell } from "@/components/layout/erp-app-shell";
import { TaxInvoiceDraftEditor } from "@/components/projects/tax-invoice-draft-editor";
import { canViewClientPayments, requireActiveUser } from "@/lib/auth";
import {
  EMIRATES,
  eInvoiceWarnings,
  formatInvoiceDate,
  formatInvoiceMoney,
  type TaxInvoiceLineRow,
  type TaxInvoiceRow,
} from "@/lib/invoices/tax-invoice";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function TaxInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ user, profile, displayName }, { id }] = await Promise.all([requireActiveUser(), params]);
  if (!canViewClientPayments(profile?.role)) notFound();
  const supabase = await createSupabaseClient();
  const [invoiceResult, linesResult] = await Promise.all([
    supabase.from("tax_invoices").select("*").eq("id", id).maybeSingle<TaxInvoiceRow>(),
    supabase.from("tax_invoice_lines").select("*").eq("invoice_id", id).order("line_no").returns<TaxInvoiceLineRow[]>(),
  ]);
  if (invoiceResult.error) console.error("TAX INVOICE READ ERROR", invoiceResult.error.message);
  if (linesResult.error) console.error("TAX INVOICE LINES READ ERROR", linesResult.error.message);
  const invoice = invoiceResult.data;
  if (!invoice) notFound();
  const lines = linesResult.data ?? [];
  const warnings = eInvoiceWarnings(invoice);
  const emirate = EMIRATES.find(([code]) => code === invoice.client_emirate_code)?.[1];

  const details: Array<[string, string | null | undefined]> = [
    ["Client", invoice.client_company_name],
    ["Client TRN", invoice.client_trn],
    ["Contact", invoice.client_contact_name],
    ["Phone", invoice.client_phone],
    ["Address", [invoice.client_address, invoice.client_city, emirate].filter(Boolean).join(", ")],
    ["Invoice date", formatInvoiceDate(invoice.invoice_date)],
    ["Quotation", invoice.quotation_no],
    ["DO number", invoice.do_number],
    ["LPO number", invoice.lpo_number],
    ["LPO date", formatInvoiceDate(invoice.lpo_date)],
  ];

  return (
    <ErpAppShell
      eyebrow="PROJECTS"
      title={`Tax invoice ${invoice.invoice_number ?? "(draft)"}`}
      description={`Project File ${invoice.order_no}`}
      role={profile?.role ?? null}
      userDisplayName={displayName}
      userEmail={user.email}
      userAvatarUrl={profile?.avatar_url ?? null}
      userRole={profile?.role ?? null}
    >
      <div className="px-3 py-4 xl:px-8 xl:py-6">
        <Link href={`/projects/orders/${encodeURIComponent(invoice.order_no)}`} className="text-sm font-semibold text-emerald-800 underline">
          ← Back to Project File
        </Link>

        {warnings.length > 0 ? (
          <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <p className="font-semibold">E-invoicing will need these later (you can still save):</p>
            <ul className="mt-1 list-disc pl-4">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
          </div>
        ) : null}

        <section className="mt-3 rounded-lg border border-zinc-200 bg-white p-3 shadow-sm xl:p-5">
          <p className="text-xs font-semibold capitalize text-zinc-500">Status: {invoice.status}</p>
          <dl className="mt-3 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2 xl:grid-cols-3">
            {details.map(([label, value]) => (
              <div key={label} className="border-b border-zinc-100 pb-2">
                <dt className="font-semibold text-zinc-500">{label}</dt>
                <dd className="mt-1 break-words text-zinc-900">{value || "-"}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
                <tr className="border-b border-zinc-200 text-right">
                  <th className="py-2 pr-3 text-left">Description</th>
                  <th className="py-2 pr-3">Qty</th>
                  <th className="py-2 pr-3">Unit price</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">VAT</th>
                  <th className="py-2 pr-3">VAT amount</th>
                  <th className="py-2">Net total</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.line_no} className="border-b border-zinc-100 text-right align-top">
                    <td className="py-2 pr-3 text-left">{line.description}</td>
                    <td className="py-2 pr-3">{Number(line.qty)}</td>
                    <td className="py-2 pr-3">{formatInvoiceMoney(line.unit_price)}</td>
                    <td className="py-2 pr-3">{formatInvoiceMoney(line.amount)}</td>
                    <td className="py-2 pr-3">{Number(line.vat_rate)}%</td>
                    <td className="py-2 pr-3">{formatInvoiceMoney(line.vat_amount)}</td>
                    <td className="py-2">{formatInvoiceMoney(line.net_total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="text-right font-semibold text-zinc-950">
                  <td className="py-2 pr-3 text-left" colSpan={3}>Total (AED)</td>
                  <td className="py-2 pr-3">{formatInvoiceMoney(invoice.subtotal)}</td>
                  <td />
                  <td className="py-2 pr-3">{formatInvoiceMoney(invoice.vat_amount)}</td>
                  <td className="py-2">{formatInvoiceMoney(invoice.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {invoice.status === "draft" ? (
          // Remount after a save so the form shows what the database stored.
          <TaxInvoiceDraftEditor key={JSON.stringify([invoice, lines])} invoice={invoice} lines={lines} />
        ) : null}
      </div>
    </ErpAppShell>
  );
}
