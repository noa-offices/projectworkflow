"use client";

// "Client brand and country" dialog of the local builder (screen only). The decisions live in lib/quotations/client-brand-bulk.
import { useEffect, useId, useRef, useState } from "react";
import type { LocalQuotationItem } from "@/lib/local/quotation-workspace";
import type { ClientFacing } from "@/lib/quotations/client-facing-brand";
import {
  canOfferAddToList,
  clientBrandChoiceFor,
  clientBrandPatch,
  clientBrandPreview,
  clientBrandSuggestions,
  clientBrandTextWarning,
  eligibleClientBrandRows,
  sentQuotationWarning,
  sharedSupplierWarnings,
  withSavedCountry,
  type ClientBrandChoice,
  type ClientBrandMode,
  type SavedBrand,
} from "@/lib/quotations/client-brand-bulk";

const button = "inline-flex min-h-10 items-center rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-700 transition hover:border-emerald-900 hover:text-emerald-900";
const field = "h-10 w-full rounded-md border border-zinc-200 px-3 text-sm text-zinc-900 outline-none focus:border-emerald-800";
const NEW_NAME = "";

function Choices({ legend, name, labels, selected, onSelect }: {
  legend: string;
  name: string;
  labels: Record<ClientBrandMode, string>;
  selected: ClientBrandMode;
  onSelect: (mode: ClientBrandMode) => void;
}) {
  return (
    <>
      <legend className="text-sm font-semibold text-zinc-950">{legend}</legend>
      {(Object.keys(labels) as ClientBrandMode[]).map((mode) => (
        <label key={mode} className="flex min-h-10 cursor-pointer items-center gap-3 text-sm text-zinc-800">
          <input type="radio" name={name} checked={selected === mode} onChange={() => onSelect(mode)} className="h-4 w-4" />
          {labels[mode]}
        </label>
      ))}
    </>
  );
}

export function ClientBrandDialog({ rows, allItems, status, savedBrands, onApply, onClose }: {
  /** The selected rows. */
  rows: LocalQuotationItem[];
  allItems: LocalQuotationItem[];
  status: string;
  savedBrands: SavedBrand[];
  /** addToList is set when the user ticked "Also add this name to the saved list". */
  onApply: (patch: ClientFacing, addToList?: SavedBrand) => void;
  onClose: () => void;
}) {
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const eligible = eligibleClientBrandRows(rows);
  const suggestions = clientBrandSuggestions(allItems, savedBrands);
  const [choice, setChoice] = useState(() => clientBrandChoiceFor(eligible));
  const [typing, setTyping] = useState(() => !suggestions.brands.includes(choice.brandText));

  const [countryFromList, setCountryFromList] = useState(false);
  const [addToList, setAddToList] = useState(false);
  const offerAdd = canOfferAddToList(choice, savedBrands);

  function pickBrand(next: ClientBrandChoice) {
    const filled = withSavedCountry(next, savedBrands, countryFromList);
    setChoice(filled.choice);
    setCountryFromList(filled.countryFromList);
  }
  function chooseCountry(next: ClientBrandChoice) {
    setChoice(next);
    setCountryFromList(false);
  }
  function apply() {
    if (!patch || !eligible.length) return;
    onApply(patch, offerAdd && addToList ? { name: choice.brandText.trim(), country: choice.origin === "custom" ? choice.originText.trim() : null } : undefined);
  }

  // showModal gives the focus trap, Escape and focus return.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const patch = clientBrandPatch(choice);
  const changesBrand = choice.brand !== "keep";
  const warnings = [
    sentQuotationWarning(status),
    ...(changesBrand ? sharedSupplierWarnings(allItems, eligible.map((row) => row.id)) : []),
    changesBrand ? clientBrandTextWarning(eligible) : null,
  ].filter((warning): warning is string => Boolean(warning));

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-labelledby={`${id}-title`}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-lg border border-zinc-200 bg-white p-0 shadow-xl backdrop:bg-zinc-950/40 print:hidden"
    >
      <form
        className="max-h-[calc(100vh-4rem)] space-y-4 overflow-y-auto p-5 text-left"
        onSubmit={(event) => { event.preventDefault(); apply(); }}
      >
        <div>
          <h2 id={`${id}-title`} className="text-base font-semibold text-zinc-950">Client brand and country</h2>
          <p className="mt-1 text-xs text-zinc-500">What the client sees on quotations and documents. Procurement always sees the real brand.</p>
        </div>

        <fieldset>
          <Choices legend="Brand" name={`${id}-brand`} selected={choice.brand} onSelect={(brand) => pickBrand({ ...choice, brand })}
            labels={{ keep: "Keep the real brand", custom: "Show a different brand", hidden: "Do not show a brand" }} />
          {choice.brand === "custom" ? (
            <div className="space-y-2 pl-7">
              {suggestions.brands.length ? (
                <select
                  aria-label="Brand the client sees"
                  className={field}
                  value={typing ? NEW_NAME : choice.brandText}
                  onChange={(event) => { setTyping(event.target.value === NEW_NAME); pickBrand({ ...choice, brandText: event.target.value }); }}
                >
                  {suggestions.brands.map((name) => <option key={name} value={name}>{name}</option>)}
                  <option value={NEW_NAME}>Type a new name...</option>
                </select>
              ) : null}
              {typing || !suggestions.brands.length ? (
                <input aria-label="New brand name" placeholder="Brand name" className={field} value={choice.brandText} onChange={(event) => setChoice({ ...choice, brandText: event.target.value })} />
              ) : null}
              {offerAdd ? (
                <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm text-zinc-800">
                  <input type="checkbox" checked={addToList} onChange={(event) => setAddToList(event.target.checked)} className="h-4 w-4" />
                  Also add this name to the saved list
                </label>
              ) : null}
            </div>
          ) : null}
        </fieldset>

        <fieldset>
          <Choices legend="Country" name={`${id}-origin`} selected={choice.origin} onSelect={(origin) => chooseCountry({ ...choice, origin })}
            labels={{ keep: "Keep the real country", custom: "Show a different country", hidden: "Do not show a country" }} />
          {choice.origin === "custom" ? (
            <div className="pl-7">
              <input aria-label="Country the client sees" placeholder="Country" list={`${id}-countries`} className={field} value={choice.originText} onChange={(event) => chooseCountry({ ...choice, originText: event.target.value })} />
              <datalist id={`${id}-countries`}>{suggestions.countries.map((country) => <option key={country} value={country} />)}</datalist>
            </div>
          ) : null}
        </fieldset>

        {patch && eligible.length ? <p aria-live="polite" className="rounded-md bg-zinc-50 px-3 py-2 text-sm font-semibold text-zinc-900">{clientBrandPreview(eligible[0], patch)}</p> : null}

        {warnings.length ? (
          <ul className="space-y-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={button} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={!patch || !eligible.length} className="inline-flex min-h-10 items-center rounded-md bg-emerald-900 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-zinc-300">
            Apply to {eligible.length} {eligible.length === 1 ? "row" : "rows"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
