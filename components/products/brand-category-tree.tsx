"use client";

import { ChevronDown, ChevronRight, Ellipsis, Pencil, Search } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { visibleBrandCategories, type BrandCategory, type BrandCategoryBranch } from "@/lib/products/brand-category-tree";

type CategoryAction = (formData: FormData) => Promise<void>;

const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800";
const secondary = `inline-flex shrink-0 items-center justify-center rounded-lg border border-zinc-300 bg-white text-sm font-semibold text-zinc-900 hover:bg-zinc-50 ${focusRing}`;
const button = `${secondary} h-9 px-3`;
const primary = `inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-[#064e3b] px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 ${focusRing}`;
const iconButton = `${secondary} size-8`;
const input = "h-9 w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/15";

function focusInput(element: HTMLInputElement | null) {
  element?.focus();
}

function CategoryContext({ brandId, mainId }: { brandId: string; mainId: string }) {
  return <>
    <input type="hidden" name="brand_id" value={brandId} />
    <input type="hidden" name="redirect_category_id" value={mainId} />
  </>;
}

function CategoryEdit({ category, mainId, updateAction, onCancel, onSubmit }: {
  category: BrandCategory;
  mainId: string;
  updateAction: CategoryAction;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    <form action={updateAction} onSubmit={onSubmit} className="border-y border-emerald-200 bg-[#ecfdf5] px-4 py-3">
      <input type="hidden" name="id" value={category.id} />
      <CategoryContext brandId={category.brand_id} mainId={mainId} />
      <input type="hidden" name="parent_id" value={category.parent_id ?? ""} />
      <input type="hidden" name="description" value={category.description ?? ""} />
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-emerald-800">Editing: {category.name}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-28 flex-1 text-xs text-zinc-600">
          Name
          <input ref={focusInput} name="name" required defaultValue={category.name} className={`mt-1 ${input}`} />
        </label>
        <label className="w-24 text-xs text-zinc-600">
          Code
          <input name="code" defaultValue={category.code ?? ""} className={`mt-1 ${input}`} />
        </label>
        <label className="w-20 text-xs text-zinc-600">
          Sort
          <input name="sort_order" type="number" defaultValue={category.sort_order} className={`mt-1 ${input}`} />
        </label>
        <label className="flex h-9 cursor-pointer items-center gap-2 text-sm text-zinc-700">
          <input type="checkbox" role="switch" name="is_active" defaultChecked={category.is_active} className="peer sr-only" />
          <span aria-hidden="true" className="h-5 w-8 rounded-full bg-zinc-400 p-0.5 after:block after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-[#064e3b] peer-checked:after:translate-x-3 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-800" />
          Active
        </label>
        <PendingSubmitButton className={primary}>Save</PendingSubmitButton>
        <button type="button" onClick={onCancel} className={button}>Cancel</button>
      </div>
    </form>
  );
}

type MainRowControls = {
  subCount: number;
  expanded: boolean;
  sectionId: string;
  onToggle: () => void;
};

function CategoryRow({ category, mainId, subCount, expanded, sectionId, onToggle, onEdit, editRef, archiveAction, onArchive }: {
  category: BrandCategory;
  mainId: string;
  onEdit: () => void;
  editRef: (element: HTMLButtonElement | null) => void;
  archiveAction: CategoryAction;
  onArchive: () => void;
} & Partial<MainRowControls>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const isMain = subCount !== undefined;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const nameTitle = category.description ? `${category.name} — ${category.description}` : category.name;

  return (
    <div className={`flex items-center gap-2 border-b border-zinc-100 pr-3 sm:gap-3 sm:pr-5 ${isMain ? `min-h-[52px] pl-3 sm:pl-4 ${expanded ? "bg-zinc-50" : ""}` : "min-h-11 pl-3 sm:pl-6"}`}>
      {isMain ? (
        <button type="button" aria-expanded={expanded} aria-controls={sectionId} onClick={onToggle} className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1.5 text-left text-sm font-semibold text-zinc-950 ${focusRing}`}>
          <Chevron size={16} aria-hidden="true" className="shrink-0 text-zinc-600" />
          <span className="truncate" title={nameTitle}>{category.name}</span>
        </button>
      ) : <span className="min-w-0 flex-1 truncate text-sm text-zinc-950" title={nameTitle}>{category.name}</span>}
      <span className="w-12 shrink-0 truncate text-xs text-zinc-600 sm:w-24" title={isMain ? undefined : category.code ?? undefined}>
        {isMain ? `${subCount} ${subCount === 1 ? "sub" : "subs"}` : category.code}
      </span>
      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${category.is_active ? "bg-[#d1fae5] text-[#065f46]" : "bg-zinc-100 text-zinc-600"}`}>
        {category.is_active ? "Active" : "Inactive"}
      </span>
      <button ref={editRef} type="button" onClick={onEdit} aria-label={`Edit ${category.name}`} className={iconButton}><Pencil size={14} aria-hidden="true" /></button>
      <div
        className="relative"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !menuOpen) return;
          event.stopPropagation();
          setMenuOpen(false);
          menuButton.current?.focus();
        }}
      >
        <button ref={menuButton} type="button" aria-label={`More actions for ${category.name}`} aria-expanded={menuOpen} aria-controls={menuId} onClick={() => setMenuOpen(!menuOpen)} className={iconButton}>
          <Ellipsis size={16} aria-hidden="true" />
        </button>
        <div id={menuId} hidden={!menuOpen} className="absolute right-0 z-10 mt-1 min-w-28 rounded-lg border border-zinc-200 bg-white p-1 shadow-md">
          {menuOpen ? (
            <form action={archiveAction} onSubmit={onArchive}>
              <input type="hidden" name="id" value={category.id} />
              <CategoryContext brandId={category.brand_id} mainId={mainId} />
              <ConfirmSubmitButton message={`This will move the ${isMain ? "category" : "subcategory"} to Archive. You can restore it later.`} className={`w-full rounded-md px-3 py-2 text-left text-sm font-medium text-red-700 hover:bg-red-50 ${focusRing}`}>
                Archive
              </ConfirmSubmitButton>
            </form>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function BrandCategoryTree({ brandId, tree, selectedMainId, createAction, updateAction, archiveAction }: {
  brandId: string;
  tree: BrandCategoryBranch[];
  selectedMainId: string;
  createAction: CategoryAction;
  updateAction: CategoryAction;
  archiveAction: CategoryAction;
}) {
  const sectionsId = useId();
  const [search, setSearch] = useState("");
  const [openOverrides, setOpenOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [searchOverrides, setSearchOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [editing, setEditing] = useState<BrandCategory | null>(null);
  const [addingToTree, setAddingToTree] = useState<BrandCategoryBranch[] | null>(null);
  const addMainButton = useRef<HTMLButtonElement>(null);
  const returnFocusId = useRef<string | null>(null);
  const searching = Boolean(search.trim());
  const isAddingMain = addingToTree === tree;
  const branches = visibleBrandCategories(tree, search, selectedMainId, searching ? searchOverrides : openOverrides);

  function setExpanded(ids: string[], expanded: boolean) {
    const setOverrides = searching ? setSearchOverrides : setOpenOverrides;
    setOverrides((current) => {
      const next = new Map(current);
      for (const id of ids) next.set(id, expanded);
      return next;
    });
  }

  function revealMain(mainId: string) {
    setSearch("");
    if (mainId) setOpenOverrides((current) => new Map(current).set(mainId, true));
  }

  function renderRow(category: BrandCategory, mainId: string, mainProps?: MainRowControls) {
    return editing === category ? (
      <CategoryEdit
        category={category}
        mainId={mainId}
        updateAction={updateAction}
        onCancel={() => { returnFocusId.current = category.id; setEditing(null); }}
        onSubmit={() => revealMain(mainId)}
      />
    ) : (
      <CategoryRow
        category={category}
        mainId={mainId}
        archiveAction={archiveAction}
        onArchive={() => revealMain(mainId)}
        onEdit={() => setEditing(category)}
        editRef={(element) => {
          if (element && returnFocusId.current === category.id) {
            returnFocusId.current = null;
            element.focus();
          }
        }}
        {...mainProps}
      />
    );
  }

  return (
    <section aria-label="Brand categories" className="bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 px-3 py-3 sm:px-5">
        <label className="relative min-w-52 flex-1">
          <span className="sr-only">Search category or subcategory</span>
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 text-zinc-500" />
          <input type="search" value={search} placeholder="Search category or subcategory" onChange={(event) => {
            setSearch(event.target.value);
            setSearchOverrides(new Map());
          }} className={`${input} pl-9`} />
        </label>
        <button type="button" onClick={() => setExpanded(branches.map(({ main }) => main.id), true)} className={button}>Expand all</button>
        <button type="button" onClick={() => setExpanded(branches.map(({ main }) => main.id), false)} className={button}>Collapse all</button>
        <button ref={addMainButton} type="button" onClick={() => setAddingToTree(isAddingMain ? null : tree)} aria-expanded={isAddingMain} aria-controls={`${sectionsId}-add-main`} className={primary}>+ Add main category</button>
      </div>
      <div id={`${sectionsId}-add-main`} hidden={!isAddingMain}>
        {isAddingMain ? (
          <form action={createAction} onSubmit={() => revealMain(selectedMainId)} className="flex flex-wrap items-end gap-2 border-b border-emerald-200 bg-emerald-50 px-3 py-3 sm:px-5">
            <CategoryContext brandId={brandId} mainId={selectedMainId} />
            <input type="hidden" name="is_active" value="on" />
            <label className="min-w-32 flex-1 text-xs text-zinc-600">Name<input ref={focusInput} name="name" required className={`mt-1 ${input}`} /></label>
            <label className="w-32 text-xs text-zinc-600">Code (optional)<input name="code" className={`mt-1 ${input}`} /></label>
            <PendingSubmitButton className={primary}>Add</PendingSubmitButton>
            <button type="button" onClick={() => { setAddingToTree(null); addMainButton.current?.focus(); }} className={button}>Cancel</button>
          </form>
        ) : null}
      </div>
      {branches.length ? (
        <ul role="list">
          {branches.map(({ main, subs, subCount, open }) => {
            const sectionId = `${sectionsId}-${main.id}`;
            const addLabel = `Add subcategory to ${main.name}`;
            return (
              <li key={main.id}>
                {renderRow(main, main.id, { subCount, expanded: open, sectionId, onToggle: () => setExpanded([main.id], !open) })}
                <div id={sectionId} hidden={!open} className="ml-[31px] border-l-2 border-[#d1fae5]">
                  {open ? <>
                    {subs.length ? (
                      <ul role="list">{subs.map((sub) => <li key={sub.id}>{renderRow(sub, main.id)}</li>)}</ul>
                    ) : <p className="px-3 pt-3 text-sm text-zinc-600 sm:px-6">No subcategories yet. Type a name and press Enter.</p>}
                    <form action={createAction} onSubmit={() => revealMain(main.id)} className="flex gap-2 border-b border-zinc-100 px-3 py-2.5 sm:pl-6 sm:pr-5">
                      <CategoryContext brandId={brandId} mainId={main.id} />
                      <input type="hidden" name="parent_id" value={main.id} />
                      <input type="hidden" name="is_active" value="on" />
                      <label className="min-w-0 flex-1">
                        <span className="sr-only">{addLabel}</span>
                        <input name="name" required placeholder={addLabel} className={input} />
                      </label>
                      <PendingSubmitButton aria-label={addLabel} className={primary}>Add</PendingSubmitButton>
                    </form>
                  </> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p role="status" className="px-5 py-8 text-center text-sm text-zinc-600">{searching ? "No categories match your search." : "No main categories yet."}</p>}
    </section>
  );
}
