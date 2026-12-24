import { createClient as createSupabaseClient } from "@/lib/supabase/server";
import { wafeqConfigProblem } from "@/lib/wafeq";

/** Wafeq e-invoicing (sandbox). System owner and admin manager only. */
export async function WafeqConnectionCard() {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase
    .from("wafeq_connections")
    .select("taxpayer_name,tin,connected_at")
    .eq("environment", "sandbox")
    .maybeSingle<{ taxpayer_name: string | null; tin: string | null; connected_at: string }>();
  if (error) console.error("WAFEQ CONNECTION READ ERROR", error.message);
  const problem = wafeqConfigProblem();

  return (
    <section className="mt-5 rounded-lg border border-zinc-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-zinc-950">E-invoicing (Wafeq sandbox)</h2>
      <p className="mt-2 text-sm leading-6 text-zinc-500">Test connection only. Nothing is sent to the tax authority.</p>
      <p className="mt-3 text-sm font-semibold text-zinc-800">
        {error
          ? "Could not read the connection."
          : data
            ? `Connected: ${data.taxpayer_name || "Unnamed taxpayer"} (TIN ${data.tin || "not given"})`
            : "Not connected"}
      </p>
      {problem ? (
        <p role="alert" className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{problem}</p>
      ) : (
        <a href="/api/wafeq/connect" className="mt-4 inline-flex rounded-md bg-emerald-900 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">
          {data ? "Reconnect Wafeq (sandbox)" : "Connect Wafeq (sandbox)"}
        </a>
      )}
    </section>
  );
}
