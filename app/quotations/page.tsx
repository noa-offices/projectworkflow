import { ClientTaxFields } from "@/components/clients/client-tax-fields";
import { Suspense } from "react";
import { ErpAppShell } from "@/components/layout/erp-app-shell";
import { ListPageSkeleton } from "@/components/layout/list-page-skeleton";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { QuotationFolderForm, type QuotationFolderFormClient } from "@/components/quotations/quotation-folder-form";
import { QuotationListLiveFilter } from "@/components/quotations/quotation-list-live-filter";
import { requireActiveUser, type AuthenticatedUser } from "@/lib/auth";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { latestEditorByQuotation, type QuotationAuditActorRow, type QuotationPeople } from "@/lib/quotations/quotation-people";
import { profileDisplayName } from "@/lib/user-display";
import { createQuotation, createQuotationClient } from "./actions";

export const dynamic = "force-dynamic";

type QuotationsPageProps = {
  searchParams?: Promise<{
    client?: string;
    fromOpportunity?: string;
    message?: string;
    project?: string;
    q?: string;
    status?: string;
    year?: string;
  }>;
};

type Client = QuotationFolderFormClient;

type SalespersonProfile = { id: string; full_name: string | null; email: string | null };

type Project = {
  id: string;
  client_id: string;
  project_name: string;
  project_number: string | null;
  project_code: string | null;
  project_year: number | null;
};

type Quotation = {
  approved_salesperson_id: string | null;
  id: string;
  client_id: string;
  project_id: string | null;
  legacy_reference: string | null;
  quotation_no: string | null;
  title: string;
  quotation_date: string;
  status: string;
  layout_mode: string;
  currency: string;
  grand_total: number;
  is_active: boolean;
  salesperson_id: string | null;
  created_by: string | null;
  layout_settings: Record<string, unknown> | null;
};

function Field({
  name,
  label,
  defaultValue,
  required,
  type = "text",
}: {
  name: string;
  label: string;
  defaultValue?: string | number | null;
  required?: boolean;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase text-zinc-500">{label}</span>
      <input
        name={name}
        type={type}
        step={type === "number" ? "0.01" : undefined}
        defaultValue={defaultValue ?? ""}
        required={required}
        className="mt-1 h-10 w-full rounded-md border border-zinc-200 px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      />
    </label>
  );
}

function TextArea({
  name,
  label,
  defaultValue,
}: {
  name: string;
  label: string;
  defaultValue?: string | null;
}) {
  return (
    <label className="block md:col-span-2">
      <span className="text-xs font-semibold uppercase text-zinc-500">{label}</span>
      <textarea
        name={name}
        defaultValue={defaultValue ?? ""}
        rows={2}
        className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
      />
    </label>
  );
}

function CreateClientPanel() {
  return (
    <details className="rounded-md border border-zinc-200 bg-zinc-50 p-3 md:col-span-2 xl:col-span-3">
      <summary className="cursor-pointer text-sm font-semibold text-emerald-900">
        Create new client
      </summary>
      <form action={createQuotationClient} className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <input type="hidden" name="return_to" value="/sales/quotations" />
        <Field name="company_name" label="Client / Company Name" required />
        <Field name="contact_person" label="Contact Person" />
        <Field name="phone" label="Phone / Mobile" />
        <Field name="email" label="Email" type="email" />
        <Field name="address" label="Address / Location" />
        <Field name="city" label="City" />
        <Field name="country" label="Country" defaultValue="UAE" />
        <ClientTaxFields />
        <TextArea name="notes" label="Notes" />
        <div className="flex justify-end md:col-span-2 xl:col-span-3">
          <PendingSubmitButton
            className="h-10 rounded-md border border-emerald-900 px-4 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:border-zinc-300 disabled:text-zinc-400"
            pendingLabel="Creating client..."
          >
            Create and select client
          </PendingSubmitButton>
        </div>
      </form>
    </details>
  );
}

function QuotationForm({
  clients,
  selectedClientId,
  salespersonProfiles,
  currentUserId,
}: {
  clients: Client[];
  selectedClientId?: string;
  salespersonProfiles: SalespersonProfile[];
  currentUserId: string;
}) {
  return (
    <QuotationFolderForm
      action={createQuotation}
      clients={clients}
      currentUserId={currentUserId}
      mode="create"
      returnTo="/sales/quotations"
      salespersonProfiles={salespersonProfiles}
      values={{ clientId: selectedClientId }}
    />
  );
}

export default async function QuotationsPage({ searchParams }: QuotationsPageProps) {
  // Auth, status checks and redirects run here, before the Suspense boundary.
  const auth = await requireActiveUser();
  const { user, profile, displayName } = auth;

  return (
    <ErpAppShell
      title="Quotations"
      description="Create quotations directly from client enquiries, then build revisions, options, and Project Files."
      role={profile?.role ?? null}
      userDisplayName={displayName}
      userEmail={user.email}
      userAvatarUrl={profile?.avatar_url ?? null}
      userRole={profile?.role ?? null}
    >
      <Suspense fallback={<ListPageSkeleton />}>
        <QuotationsContent searchParams={searchParams} auth={auth} />
      </Suspense>
    </ErpAppShell>
  );
}

async function QuotationsContent({ searchParams, auth }: QuotationsPageProps & { auth: AuthenticatedUser }) {
  const { user, profile } = auth;
  const resolvedSearchParams = await searchParams;
  const message = resolvedSearchParams?.message;
  const query = resolvedSearchParams?.q?.trim() ?? "";
  const selectedStatus = resolvedSearchParams?.status ?? "";
  const selectedClientId = resolvedSearchParams?.client ?? "";
  const selectedProjectId = resolvedSearchParams?.project ?? "";
  const selectedYear = resolvedSearchParams?.year ?? "";
  const canManageRecords =
    profile?.role === "system_owner" ||
    profile?.role === "admin_manager" ||
    profile?.role === "procurement_manager" ||
    profile?.role === "sales_designer" ||
    profile?.role === "sales_coordinator" ||
    profile?.role === "designer";
  const canManageQuotationFolders =
    profile?.role === "system_owner" ||
    profile?.role === "admin_manager" ||
    profile?.role === "procurement_manager" ||
    profile?.role === "sales_designer" ||
    profile?.role === "sales_coordinator" ||
    profile?.role === "designer";
  const supabase = await createSupabaseClient();

  const adminResult = createAdminClient();
  if (!adminResult.client) throw new Error(adminResult.error ?? "Admin client unavailable");
  const adminClient = adminResult.client;

  // The four reads are independent of each other, so they run together.
  const [
    { data: clients, error: clientsError },
    { data: salespersonProfiles },
    { data: projects, error: projectsError },
    { data: quotations, error: quotationsError },
  ] = await Promise.all([
    supabase
      .from("clients")
      .select("id,company_name,contact_person,email,phone,address,city")
      .order("company_name", { ascending: true })
      .returns<Client[]>(),
    adminClient
      .from("profiles")
      .select("id,full_name,email")
      .eq("role", "sales_designer")
      .eq("account_status", "active")
      .order("full_name", { ascending: true })
      .returns<SalespersonProfile[]>(),
    supabase
      .from("projects")
      .select("id,client_id,project_name,project_number,project_code,project_year")
      .order("project_name", { ascending: true })
      .returns<Project[]>(),
    supabase
      .from("quotations")
      .select("id,client_id,project_id,legacy_reference,quotation_no,title,quotation_date,status,layout_mode,currency,grand_total,is_active,approved_salesperson_id,salesperson_id,created_by,layout_settings")
      .order("created_at", { ascending: false })
      .returns<Quotation[]>(),
  ]);

  if (clientsError) console.error("QUOTATION CLIENTS LIST ERROR", clientsError.message);
  if (projectsError) console.error("QUOTATION PROJECTS LIST ERROR", projectsError.message);
  if (quotationsError) console.error("QUOTATIONS LIST ERROR", quotationsError.message);

  const clientList = clients ?? [];
  const projectList = projects ?? [];
  const quotationList = quotations ?? [];

  // Who made each quotation and who last worked on it (Sales Manager stays the owner).
  const auditColumns = "entity_type,entity_id,parent_entity_type,parent_entity_id,created_by,created_at";
  const [{ data: ownAuditRows, error: ownAuditError }, { data: childAuditRows, error: childAuditError }] = await Promise.all([
    supabase
      .from("audit_activity_log")
      .select(auditColumns)
      .eq("entity_type", "quotation")
      .not("created_by", "is", null)
      .order("created_at", { ascending: false })
      .limit(3000)
      .returns<QuotationAuditActorRow[]>(),
    supabase
      .from("audit_activity_log")
      .select(auditColumns)
      .eq("parent_entity_type", "quotation")
      .not("created_by", "is", null)
      .order("created_at", { ascending: false })
      .limit(3000)
      .returns<QuotationAuditActorRow[]>(),
  ]);
  if (ownAuditError) console.warn("QUOTATION LIST AUDIT ERROR", ownAuditError.message);
  if (childAuditError) console.warn("QUOTATION LIST CHILD AUDIT ERROR", childAuditError.message);
  const lastEditorById = latestEditorByQuotation([...(ownAuditRows ?? []), ...(childAuditRows ?? [])]);
  const peopleIds = Array.from(new Set([
    ...quotationList.map((quotation) => quotation.created_by),
    ...Array.from(lastEditorById.values()).map((editor) => editor.userId),
  ].filter((value): value is string => Boolean(value))));
  const peopleNameById = new Map<string, string>();
  if (peopleIds.length) {
    const { data: peopleProfiles, error: peopleProfilesError } = await adminClient
      .from("profiles")
      .select("id,full_name,email")
      .in("id", peopleIds)
      .returns<Array<{ id: string; full_name: string | null; email: string | null }>>();
    if (peopleProfilesError) console.warn("QUOTATION LIST PEOPLE ERROR", peopleProfilesError.message);
    for (const person of peopleProfiles ?? []) peopleNameById.set(person.id, profileDisplayName(person));
  }
  const quotationPeople: Record<string, QuotationPeople> = {};
  for (const quotation of quotationList) {
    const editor = lastEditorById.get(quotation.id);
    quotationPeople[quotation.id] = {
      createdByName: quotation.created_by ? (peopleNameById.get(quotation.created_by) ?? null) : null,
      lastEditedByName: editor ? (peopleNameById.get(editor.userId) ?? null) : null,
      lastEditedAt: editor?.at ?? null,
    };
  }
  const projectYears = Array.from(
    new Set([
      ...projectList.map((project) => project.project_year).filter((year): year is number => year !== null),
      ...quotationList
        .filter((quotation) => !quotation.project_id)
        .map((quotation) => new Date(quotation.quotation_date).getFullYear())
        .filter((year) => Number.isFinite(year)),
    ]),
  ).sort((a, b) => b - a);

  return (
      <div className="px-4 py-4 sm:px-8 sm:py-6">
        <div className="mb-3 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="hidden text-sm text-zinc-500 sm:block">
            Open a folder to review numbers, documents, revisions, options, and builder actions.
          </p>
          {message ? (
            <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-950">
              {message}
            </p>
          ) : null}
        </div>

        <QuotationListLiveFilter
          canDeleteFolders={canManageQuotationFolders}
          clients={clientList.map(({ id, company_name }) => ({ id, company_name }))}
          initialFilters={{
            client: selectedClientId,
            project: selectedProjectId,
            q: query,
            status: selectedStatus,
            year: selectedYear,
          }}
          projectYears={projectYears}
          projects={projectList}
          quotations={quotationList}
          quotationPeople={quotationPeople}
          salespersonProfiles={salespersonProfiles ?? []}
        >
          {canManageRecords ? (
            <details open={!quotationList.length || Boolean(selectedClientId)} className="mt-6 rounded-lg border border-zinc-200 bg-white p-5 shadow-sm">
              <summary className="cursor-pointer text-lg font-semibold text-zinc-950">
                Create new quotation
              </summary>
              <p className="mt-1 text-sm text-zinc-500">
                Start with a client and document details. Project File creation happens after the quotation is Client Confirmed.
              </p>
              <div className="mt-5">
                <div className="grid gap-4">
                  <CreateClientPanel />
                  <QuotationForm
                    clients={clientList}
                    selectedClientId={selectedClientId}
                    salespersonProfiles={salespersonProfiles ?? []}
                    currentUserId={user.id}
                  />
                </div>
              </div>
            </details>
          ) : null}
        </QuotationListLiveFilter>
      </div>
  );
}
