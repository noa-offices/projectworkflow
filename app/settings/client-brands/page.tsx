import Link from "next/link";
import { redirect } from "next/navigation";
import { ErpAppShell } from "@/components/layout/erp-app-shell";
import { requireActiveUser } from "@/lib/auth";
import { canManageClientBrandNames, isMissingListError, readClientBrandNames } from "@/lib/quotations/client-brand-names";
import {
  addClientBrandNameFromForm,
  renameClientBrandName,
  setClientBrandNameActive,
  setClientBrandNameCountry,
} from "./actions";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams?: Promise<{ message?: string; messageType?: string }>;
};

const field = "h-10 min-w-0 flex-1 rounded-md border border-zinc-200 px-3 text-sm text-zinc-900 outline-none focus:border-emerald-800";
const button = "h-10 shrink-0 rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900";

export default async function ClientBrandsSettingsPage({ searchParams }: PageProps) {
  const { user, profile, displayName } = await requireActiveUser();
  if (!canManageClientBrandNames(profile?.role)) redirect("/dashboard");

  const params = await searchParams;
  const { data, error } = await readClientBrandNames();
  const notSetUp = isMissingListError(error);

  return (
    <ErpAppShell
      title="Client Brand Names"
      description="Names staff can pick as the brand the client sees. Changing this list does not change any quotation."
      role={profile?.role ?? null}
      userDisplayName={displayName}
      userEmail={user.email}
      userAvatarUrl={profile?.avatar_url ?? null}
      userRole={profile?.role ?? null}
    >
      <div className="mx-auto grid max-w-5xl gap-6 px-5 py-6 sm:px-8">
        <Link href="/settings" className="text-sm font-semibold text-emerald-900">Back to settings</Link>

        {params?.message ? (
          <p role="status" className={`rounded-md border px-4 py-3 text-sm ${params.messageType === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>{params.message}</p>
        ) : null}

        {error ? (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {notSetUp ? "The saved brand list is not set up yet." : "The saved brand list could not be loaded. Please try again."}
          </p>
        ) : (
          <>
            <form action={addClientBrandNameFromForm} className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 bg-white px-5 py-4 shadow-sm">
              <input name="name" required maxLength={120} placeholder="Brand name" aria-label="New brand name" className={field} />
              <input name="country" maxLength={80} placeholder="Country (optional)" aria-label="Country for the new name" className={field} />
              <button type="submit" className="h-10 shrink-0 rounded-md bg-emerald-900 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800">Add name</button>
            </form>

            <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white shadow-sm">
              <table className="min-w-full divide-y divide-zinc-200 text-sm">
                <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Country</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {(data ?? []).map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-4">
                        <form action={renameClientBrandName} className="flex items-center gap-2">
                          <input type="hidden" name="id" value={row.id} />
                          <input name="name" key={row.name} defaultValue={row.name} required maxLength={120} aria-label={`Name for ${row.name}`} className={field} />
                          <button type="submit" className={button}>Rename</button>
                        </form>
                      </td>
                      <td className="px-4 py-4">
                        <form action={setClientBrandNameCountry} className="flex items-center gap-2">
                          <input type="hidden" name="id" value={row.id} />
                          <input name="country" key={row.default_country ?? ""} defaultValue={row.default_country ?? ""} maxLength={80} aria-label={`Country for ${row.name}`} className={field} />
                          <button type="submit" className={button}>Change country</button>
                        </form>
                      </td>
                      <td className="px-4 py-4">
                        <form action={setClientBrandNameActive} className="flex items-center justify-between gap-3">
                          <input type="hidden" name="id" value={row.id} />
                          <input type="hidden" name="active" value={row.is_active ? "false" : "true"} />
                          <span className={row.is_active ? "text-emerald-900" : "text-zinc-500"}>{row.is_active ? "Active" : "Inactive"}</span>
                          <button type="submit" className={button}>{row.is_active ? "Deactivate" : "Activate"}</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                  {!data?.length ? (
                    <tr><td colSpan={3} className="px-4 py-8 text-center text-zinc-500">No names saved yet.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </ErpAppShell>
  );
}
