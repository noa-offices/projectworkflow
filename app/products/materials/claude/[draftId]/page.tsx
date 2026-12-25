import Link from "next/link";
import { ErpAppShell } from "@/components/layout/erp-app-shell";
import { MaterialBatchApply } from "@/components/products/material-batch-apply";
import { requireProductLibraryManager } from "@/lib/auth";
import { parseMaterialBatchPayload } from "@/lib/mcp/materials";
import { MCP_DRAFT_IMAGE_BUCKET, latestMcpDraftImages, mcpDraftImageFolder } from "@/lib/products/mcp-draft-images";
import { createClient } from "@/lib/supabase/server";

/** New materials Claude prepared from a supplier catalogue: check the swatches, then add them to the library. */
export default async function ClaudeMaterialDraftPage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const { user, profile, displayName } = await requireProductLibraryManager();
  const supabase = await createClient();
  const { data: draft } = await supabase.from("mcp_drafts").select("id,kind,status,title,payload,created_by,applied_record_id").eq("id", draftId).maybeSingle<{ id: string; kind: string; status: string; title: string; payload: unknown; created_by: string; applied_record_id: string | null }>();
  const payload = draft?.kind === "material_batch" ? parseMaterialBatchPayload(draft.payload) : null;
  const [{ data: brand }, { data: group }] = payload ? await Promise.all([
    supabase.from("brands").select("name").eq("id", payload.brand_id).maybeSingle<{ name: string }>(),
    payload.group_id ? supabase.from("brand_material_groups").select("group_name").eq("id", payload.group_id).maybeSingle<{ group_name: string }>() : Promise.resolve({ data: null }),
  ]) : [{ data: null }, { data: null }];
  let swatches = new Map<string, string>();
  if (draft && payload) {
    const folder = mcpDraftImageFolder(draft.created_by, draft.id);
    const { data: files } = await supabase.storage.from(MCP_DRAFT_IMAGE_BUCKET).list(folder, { limit: 1000 });
    const latest = latestMcpDraftImages((files ?? []).map((file) => file.name));
    if (latest.length) {
      const { data: signed } = await supabase.storage.from(MCP_DRAFT_IMAGE_BUCKET).createSignedUrls(latest.map((image) => `${folder}/${image.name}`), 3600);
      swatches = new Map(latest.flatMap((image, index) => signed?.[index]?.signedUrl ? [[image.rowId, signed[index].signedUrl] as [string, string]] : []));
    }
  }
  const missing = payload ? payload.materials.filter((item) => !swatches.has(item.key)).length : 0;

  return <ErpAppShell eyebrow="PRODUCTS" title="Materials from Claude" description="New materials Claude prepared in chat. Nothing is in the Brand Material Library until you add them." role={profile?.role ?? null} userDisplayName={displayName} userEmail={user.email} userAvatarUrl={profile?.avatar_url ?? null} userRole={profile?.role ?? null}>
    <div className="mx-auto grid w-full min-w-0 max-w-5xl gap-5 px-4 py-6 sm:px-8">
      {!draft || !payload ? <p role="alert" className="rounded-lg border border-red-200 bg-white p-4 text-sm text-red-700">These materials were not found.</p> : <>
        <section className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
          <h2 className="text-base font-semibold text-zinc-950">{brand?.name ?? "Brand"} · {group?.group_name ?? `${payload.new_group_name} (new group)`}</h2>
          <p className="mt-1 text-xs text-zinc-500">{payload.materials.length} materials · added marked Needs review{missing ? ` · ${missing} without a swatch` : ""}{draft.status !== "pending" ? ` · ${draft.status}` : ""}</p>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {payload.materials.map((item) => <div key={item.key} className="rounded-md border border-zinc-100 p-2">
              {swatches.get(item.key)
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={swatches.get(item.key)} alt={item.name} className="aspect-square w-full rounded object-cover" />
                : <div className="flex aspect-square w-full items-center justify-center rounded bg-zinc-100 text-[10px] text-zinc-400">No swatch</div>}
              <p className="mt-1 truncate text-xs font-semibold text-zinc-900">{[item.code, item.name].filter(Boolean).join(" ")}</p>
              <p className="truncate text-[10px] text-zinc-500">{[item.grade, item.collection, item.colour].filter(Boolean).join(" · ") || "-"}</p>
            </div>)}
          </div>
          {payload.skipped?.length ? <p className="mt-3 text-xs text-zinc-500">Already in the library, left out: {payload.skipped.map((item) => item.name).join(", ")}.</p> : null}
        </section>
        {draft.status === "pending"
          ? <MaterialBatchApply draftId={draft.id} count={payload.materials.length} />
          : <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-zinc-500">These materials were already {draft.status}.</p>{draft.status === "applied" && draft.applied_record_id ? <Link href={`/products/materials/groups/${draft.applied_record_id}`} className="inline-flex h-9 items-center rounded-md bg-emerald-800 px-4 text-sm font-semibold text-white">Open the group</Link> : null}</div>}
      </>}
    </div>
  </ErpAppShell>;
}
