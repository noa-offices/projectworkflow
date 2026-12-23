import Link from "next/link";
import { formatInvoiceDate, formatInvoiceMoney, type TaxInvoiceSummary } from "@/lib/invoices/tax-invoice";

export function ProjectInvoicesList({ invoices }: { invoices: TaxInvoiceSummary[] }) {
  return (
    <section className="mt-3 min-w-0 rounded-lg border border-zinc-200 bg-white p-3 shadow-sm xl:p-5">
      <h2 className="text-base font-semibold text-zinc-950">Invoices</h2>
      {invoices.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">No invoices yet. Use “Create invoice” on a payment stage.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
              <tr className="border-b border-zinc-200">
                <th className="py-2 pr-3">Number</th>
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3">Stage</th>
                <th className="py-2 pr-3 text-right">Total (AED)</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id} className="border-b border-zinc-100">
                  <td className="py-2 pr-3">
                    <Link href={`/projects/invoices/${invoice.id}`} className="font-semibold text-emerald-800 underline">
                      {invoice.invoice_number ?? "Draft"}
                    </Link>
                  </td>
                  <td className="py-2 pr-3">{formatInvoiceDate(invoice.invoice_date)}</td>
                  <td className="py-2 pr-3">{invoice.stage_title ?? "-"}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{formatInvoiceMoney(invoice.total)}</td>
                  <td className="py-2 capitalize">{invoice.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
