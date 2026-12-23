import { Suspense } from "react";
import { requireActiveUser, type AuthenticatedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ErpAppShell } from "@/components/layout/erp-app-shell";
import { ListPageSkeleton } from "@/components/layout/list-page-skeleton";
import { ClientsManager } from "@/components/sales/clients-manager";

export const dynamic = "force-dynamic";

export type ClientRow = {
  id: string;
  company_name: string;
  client_number: string | null;
  client_code: string | null;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  country: string;
  trn: string | null;
  emirate_code: string | null;
  legal_registration_type: string | null;
  legal_registration_number: string | null;
  legal_registration_authority: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
};

export type ClientWithCount = ClientRow & { quotationCount: number; projectCount: number };

export default async function ClientsPage() {
  // Auth, status checks and redirects run here, before the Suspense boundary.
  const auth = await requireActiveUser();
  const { user, profile, displayName } = auth;

  return (
    <ErpAppShell
      title="Clients"
      description="Manage client records, merge duplicates, and deactivate inactive clients."
      role={profile?.role ?? null}
      userDisplayName={displayName}
      userEmail={user.email}
      userAvatarUrl={profile?.avatar_url ?? null}
      userRole={profile?.role ?? null}
    >
      <Suspense fallback={<ListPageSkeleton />}>
        <ClientsContent auth={auth} />
      </Suspense>
    </ErpAppShell>
  );
}

async function ClientsContent({ auth }: { auth: AuthenticatedUser }) {
  const { profile } = auth;

  const adminResult = createAdminClient();
  if (!adminResult.client) throw new Error(adminResult.error ?? "Admin client unavailable");
  const admin = adminResult.client;

  const [{ data: clients }, { data: quotations }, { data: projects }] = await Promise.all([
    admin
      .from("clients")
      .select(
        "id,company_name,client_number,client_code,contact_person,email,phone,website,address,city,country,trn,emirate_code,legal_registration_type,legal_registration_number,legal_registration_authority,notes,is_active,created_at",
      )
      .order("company_name", { ascending: true })
      .returns<ClientRow[]>(),
    admin
      .from("quotations")
      .select("client_id")
      .returns<Array<{ client_id: string }>>(),
    admin
      .from("projects")
      .select("client_id")
      .returns<Array<{ client_id: string }>>(),
  ]);

  const countMap = new Map<string, number>();
  for (const q of quotations ?? []) {
    if (q.client_id) countMap.set(q.client_id, (countMap.get(q.client_id) ?? 0) + 1);
  }

  const projectCountMap = new Map<string, number>();
  for (const p of projects ?? []) {
    if (p.client_id) projectCountMap.set(p.client_id, (projectCountMap.get(p.client_id) ?? 0) + 1);
  }

  const clientsWithCounts: ClientWithCount[] = (clients ?? []).map((c) => ({
    ...c,
    quotationCount: countMap.get(c.id) ?? 0,
    projectCount: projectCountMap.get(c.id) ?? 0,
  }));

  const canManage =
    profile?.role === "system_owner" ||
    profile?.role === "admin_manager" ||
    profile?.role === "sales_designer" ||
    profile?.role === "sales_coordinator";

  return (
      <div className="px-5 py-6 sm:px-8">
        <ClientsManager clients={clientsWithCounts} canManage={canManage} />
      </div>
  );
}
