import {
  amountInWords,
  formatInvoiceDate,
  formatInvoiceMoney,
  type TaxInvoiceLineRow,
  type TaxInvoiceRow,
  type TaxInvoiceSeller,
} from "@/lib/invoices/tax-invoice";

// The last two rules hide the app's own widgets (assistant, indicators) so only the invoice prints.
const PRINT_CSS = `
@page { size: A4; margin: 12mm; }
html, body { background: #fff !important; }
body:has(> .tax-invoice-doc) > :not(.tax-invoice-doc) { display: none !important; }
.tax-invoice-doc thead { display: table-header-group; }
.tax-invoice-doc tr, .tax-invoice-doc .keep { break-inside: avoid; }
`;

const CELL = "border border-zinc-300 px-1.5 py-1.5 align-top";
const NUMBER = `${CELL} whitespace-nowrap text-right`;

export function TaxInvoiceDocument({ invoice, lines, seller, logoUrl }: {
  invoice: TaxInvoiceRow;
  lines: TaxInvoiceLineRow[];
  seller: TaxInvoiceSeller;
  logoUrl: string | null;
}) {
  const watermark = invoice.status === "draft" ? "DRAFT" : invoice.status === "cancelled" ? "CANCELLED" : null;
  const client: Array<[string, string | null]> = [
    ["Company Name", invoice.client_company_name],
    ["Company TRN", invoice.client_trn],
    ["Contact Name", invoice.client_contact_name],
    ["Address", [invoice.client_address, invoice.client_city].filter(Boolean).join(", ")],
    ["Phone Number", invoice.client_phone],
  ];
  const reference: Array<[string, string | null]> = [
    ["Invoice No.", invoice.invoice_number],
    ["Invoice Date", formatInvoiceDate(invoice.invoice_date)],
    ["DO Number", invoice.do_number],
    ["Quotation", invoice.quotation_no],
    ["LPO No.", invoice.lpo_number],
  ];
  const bank: Array<[string, string | null | undefined]> = [
    ["Account Name", seller.bank_account_name],
    ["Account Number", seller.bank_account_number],
    ["SWIFT Code", seller.bank_swift],
    ["IBAN", seller.bank_iban],
    ["Bank", seller.bank_name],
    ["Branch", seller.bank_branch],
  ];

  return (
    <main className="tax-invoice-doc mx-auto flex min-h-[270mm] w-full max-w-[186mm] flex-col bg-white font-sans text-[10px] leading-snug text-zinc-900">
      <style>{PRINT_CSS}</style>
      {watermark ? (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center">
          <span className={`-rotate-45 text-[84px] font-black tracking-[0.12em] ${watermark === "DRAFT" ? "text-zinc-500/20" : "text-red-600/25"}`}>{watermark}</span>
        </div>
      ) : null}

      <header className="flex items-end justify-between gap-6 border-b-2 border-zinc-900 pb-3">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- printed by Chromium, same as the quotation PDF
          <img src={logoUrl} alt={seller.company_name ?? ""} className="h-[48px] w-[190px] object-contain object-left" />
        ) : <p className="text-base font-bold">{seller.company_name}</p>}
        <div className="text-right">
          <h1 className="text-[22px] font-bold tracking-[0.08em] text-zinc-950">TAX INVOICE</h1>
          <p className="mt-0.5 text-[11px] font-semibold text-zinc-600">TRN: {seller.trn || "-"}</p>
        </div>
      </header>

      <section className="mt-4 grid grid-cols-[1.35fr_1fr] gap-4">
        {[client, reference].map((rows, index) => (
          <dl key={index} className="rounded-sm border border-zinc-300 p-3">
            {rows.map(([label, value]) => (
              <div key={label} className="grid grid-cols-[82px_minmax(0,1fr)] gap-2 py-0.5">
                <dt className="font-semibold text-zinc-500">{label}</dt>
                <dd className="font-medium [overflow-wrap:anywhere]">{value || "-"}</dd>
              </div>
            ))}
          </dl>
        ))}
      </section>

      <table className="mt-4 w-full table-fixed border-collapse">
        <colgroup>
          {["7%", "32%", "6%", "12%", "12%", "6%", "11%", "14%"].map((width, index) => <col key={index} style={{ width }} />)}
        </colgroup>
        <thead>
          <tr className="bg-zinc-900 text-[8px] uppercase tracking-wide text-white">
            {["S.No.", "Description", "Qty", "Unit Price", "Amount", "VAT", "VAT Amount", "Net Total"].map((heading) => (
              <th key={heading} className="border border-zinc-900 px-1.5 py-2 text-center font-bold">{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => (
            <tr key={line.line_no}>
              <td className={`${CELL} text-center`}>{index + 1}</td>
              <td className={`${CELL} whitespace-pre-line [overflow-wrap:anywhere]`}>{line.description}</td>
              <td className={`${CELL} text-center`}>{Number(line.qty)}</td>
              <td className={NUMBER}>{formatInvoiceMoney(line.unit_price)}</td>
              <td className={NUMBER}>{formatInvoiceMoney(line.amount)}</td>
              <td className={`${CELL} text-center`}>{Number(line.vat_rate)}%</td>
              <td className={NUMBER}>{formatInvoiceMoney(line.vat_amount)}</td>
              <td className={NUMBER}>{formatInvoiceMoney(line.net_total)}</td>
            </tr>
          ))}
          <tr className="bg-zinc-100 font-bold">
            <td colSpan={4} className={`${CELL} text-right uppercase tracking-wide`}>Net Total</td>
            <td className={NUMBER}>{formatInvoiceMoney(invoice.subtotal)}</td>
            <td className={CELL} />
            <td className={NUMBER}>{formatInvoiceMoney(invoice.vat_amount)}</td>
            <td className={NUMBER}>{formatInvoiceMoney(invoice.total)}</td>
          </tr>
        </tbody>
      </table>

      <section className="keep mt-3 flex items-stretch justify-between gap-4">
        <p className="flex-1 self-center text-[10px] font-semibold uppercase">{invoice.amount_in_words || amountInWords(invoice.total)}</p>
        <div className="flex min-w-[68mm] items-center justify-between gap-4 rounded-sm bg-zinc-950 px-4 py-3 text-white">
          <span className="text-[11px] font-bold tracking-wide">TOTAL AED</span>
          <span className="text-base font-black">{formatInvoiceMoney(invoice.total)}</span>
        </div>
      </section>

      <section className="keep mt-8">
        <p className="text-[11px] font-bold">For : {seller.company_name}</p>
        <div className="mt-12 grid grid-cols-2 gap-16 text-zinc-600">
          <p className="border-t border-zinc-400 pt-1.5">Receiver&apos;s Signature</p>
          <p className="border-t border-zinc-400 pt-1.5">Name</p>
        </div>
      </section>

      <section className="keep mt-5 rounded-sm border border-zinc-300 bg-emerald-50 p-3">
        <p>All cheques payable to: <span className="font-bold">{seller.cheque_payee || "-"}</span></p>
        <p className="mt-2 font-bold uppercase tracking-wide text-zinc-600">Bank transfer details</p>
        <dl className="mt-1 grid grid-cols-2 gap-x-6">
          {bank.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[82px_minmax(0,1fr)] gap-2 py-0.5">
              <dt className="font-semibold text-zinc-500">{label}</dt>
              <dd className="font-medium [overflow-wrap:anywhere]">{value || "-"}</dd>
            </div>
          ))}
        </dl>
      </section>

      <footer className="keep mt-auto pt-4">
        <p className="whitespace-pre-line border-t border-zinc-200 pt-2 text-center text-[8.5px] text-zinc-500">{seller.footer_text}</p>
      </footer>
    </main>
  );
}
