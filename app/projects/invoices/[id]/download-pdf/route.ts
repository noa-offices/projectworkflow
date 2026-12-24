import type { NextRequest } from "next/server";
import { canViewClientPayments, requireActiveUser } from "@/lib/auth";
import { attachmentContentDisposition } from "@/lib/http/content-disposition";
import { generatePdfBuffer } from "@/lib/server/generate-pdf-buffer";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function requestOrigin(request: NextRequest) {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const host = request.headers.get("host");
  return forwardedProto && host ? `${forwardedProto}://${host}` : new URL(request.url).origin;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { profile } = await requireActiveUser();
  if (!canViewClientPayments(profile?.role)) return new Response("Forbidden.", { status: 403 });

  const { id } = await params;
  const supabase = await createSupabaseClient();
  const { data: invoice, error } = await supabase
    .from("tax_invoices")
    .select("invoice_number,status,order_no")
    .eq("id", id)
    .maybeSingle<{ invoice_number: string | null; status: string; order_no: string }>();
  if (error) console.error("TAX INVOICE DOWNLOAD LOOKUP ERROR", error.message);
  if (!invoice) return new Response("Invoice not found.", { status: 404 });

  const printUrl = `${requestOrigin(request)}/projects/invoices/${encodeURIComponent(id)}/print`;
  try {
    const pdf = await generatePdfBuffer({
      cookieHeader: request.headers.get("cookie") ?? "",
      pdfOptions: { format: "A4" },
      sourceUrl: printUrl,
      viewport: { width: 794, height: 1123, deviceScaleFactor: 2 },
    });
    const suffix = invoice.status === "finalised" ? "" : ` - ${invoice.status.toUpperCase()}`;
    const filename = `Tax Invoice ${invoice.invoice_number ?? invoice.order_no}${suffix}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": attachmentContentDisposition(filename),
        "Content-Type": "application/pdf",
      },
    });
  } catch (pdfError) {
    console.error("TAX INVOICE DOWNLOAD ERROR", pdfError);
    return Response.redirect(printUrl, 307);
  }
}
