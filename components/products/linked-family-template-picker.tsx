"use client";

import { useRef, useState } from "react";
import type { LinkedFamilyPickerOptions } from "@/lib/products/linked-family-options";

export function LinkedFamilyTemplatePicker({
  mainBrandName,
  mainOptions,
  otherBrands,
}: LinkedFamilyPickerOptions) {
  const [showOtherBrands, setShowOtherBrands] = useState(false);
  const selectRef = useRef<HTMLSelectElement>(null);
  const hasMainOptions = mainOptions.length > 0;
  const showOtherOptions = showOtherBrands || !hasMainOptions;

  function toggleOtherBrands() {
    const select = selectRef.current;
    if (showOtherBrands && select && !mainOptions.some(({ id }) => id === select.value)) {
      select.value = "";
    }
    setShowOtherBrands(!showOtherBrands);
  }

  return (
    <div className="xl:col-span-2">
      <label className="block">
        <span className="text-xs font-semibold uppercase text-zinc-500">Product family</span>
        <select
          ref={selectRef}
          name="linked_template_id"
          required
          className="mt-1 h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none transition focus:border-emerald-800 focus:ring-2 focus:ring-emerald-900/10"
        >
          <option value="">Select product template</option>
          {hasMainOptions ? (
            <optgroup label={mainBrandName}>
              {mainOptions.map(({ id, label }) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </optgroup>
          ) : null}
          {showOtherOptions && otherBrands.map(({ brandId, brandName, options }) => (
            <optgroup key={brandId} label={brandName}>
              {options.map(({ id, label }) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {!hasMainOptions ? (
        <p className="mt-1 text-xs text-zinc-500">No other products in this brand</p>
      ) : null}
      {hasMainOptions && otherBrands.length > 0 ? (
        <button
          type="button"
          aria-expanded={showOtherBrands}
          className="mt-1 rounded-sm text-xs font-semibold text-emerald-800 hover:underline focus-visible:outline-emerald-800"
          onClick={toggleOtherBrands}
        >
          {showOtherBrands ? "Hide other brands" : "Show other brands"}
        </button>
      ) : null}
    </div>
  );
}
