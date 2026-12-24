"use server";

import { redirect } from "next/navigation";
import { requireActiveUser } from "@/lib/auth";
import type { SavedBrand } from "@/lib/quotations/client-brand-bulk";
import {
  canManageClientBrandNames,
  canUseClientBrandNames,
  isMissingListError,
  readClientBrandNames,
} from "@/lib/quotations/client-brand-names";
import { createClient } from "@/lib/supabase/server";

// The database policies are the real guard; the role checks here only give a friendly message.

type Result = { ok: true; brand: SavedBrand } | { ok: false; message: string };
type DatabaseError = { code?: string } | null;

const NOT_SET_UP = "The saved brand list is not set up yet.";
const FAILED = "That could not be saved. Please try again.";
const BAD_NAME = "Enter a name of 1 to 120 characters.";
const BAD_COUNTRY = "A country can be up to 80 characters.";

const clean = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const validName = (name: string) => name.length >= 1 && name.length <= 120;
const problem = (error: DatabaseError) => (isMissingListError(error) ? NOT_SET_UP : FAILED);

/** Used by the builder dialog and by the manage page's "Add name" row. */
export async function addClientBrandName(input: { name: string; country?: string | null }): Promise<Result> {
  const { profile } = await requireActiveUser();
  if (!canUseClientBrandNames(profile?.role)) return { ok: false, message: "You are not allowed to add names." };
  const name = clean(input.name);
  const country = clean(input.country) || null;
  if (!validName(name)) return { ok: false, message: BAD_NAME };
  if (country && country.length > 80) return { ok: false, message: BAD_COUNTRY };

  const supabase = await createClient();
  const { error } = await supabase.from("client_brand_names").insert({ name, default_country: country }).select("id").single();
  if (!error) return { ok: true, brand: { name, country } };
  if (error.code !== "23505") return { ok: false, message: problem(error) };

  const { data } = await readClientBrandNames();
  const existing = (data ?? []).find((row) => row.name.trim().toLowerCase() === name.toLowerCase());
  if (!existing) return { ok: false, message: FAILED };
  if (!existing.is_active) return { ok: false, message: "That name is on the saved list but switched off. Ask a manager to activate it." };
  return { ok: true, brand: { name: existing.name, country: existing.default_country } };
}

function back(message: string, type: "success" | "error"): never {
  redirect(`/settings/client-brands?${new URLSearchParams({ message, messageType: type })}`);
}

async function change(formData: FormData, values: Record<string, unknown>, done: string): Promise<never> {
  const { profile } = await requireActiveUser();
  if (!canManageClientBrandNames(profile?.role)) back("Only a manager can change the saved list.", "error");
  const supabase = await createClient();
  const { data, error } = await supabase.from("client_brand_names").update(values).eq("id", clean(formData.get("id"))).select("id");
  if (error) back(error.code === "23505" ? "That name is already on the list." : problem(error), "error");
  // A row the policy does not allow is silently left alone, so nothing changed means it failed.
  if (!data?.length) back(FAILED, "error");
  back(done, "success");
}

export async function addClientBrandNameFromForm(formData: FormData) {
  const result = await addClientBrandName({ name: clean(formData.get("name")), country: clean(formData.get("country")) });
  if (!result.ok) back(result.message, "error");
  back(`"${result.brand.name}" is on the list.`, "success");
}

export async function renameClientBrandName(formData: FormData) {
  const name = clean(formData.get("name"));
  if (!validName(name)) back(BAD_NAME, "error");
  await change(formData, { name }, "Name changed.");
}

export async function setClientBrandNameCountry(formData: FormData) {
  const country = clean(formData.get("country")) || null;
  if (country && country.length > 80) back(BAD_COUNTRY, "error");
  await change(formData, { default_country: country }, "Country changed.");
}

export async function setClientBrandNameActive(formData: FormData) {
  const active = clean(formData.get("active")) === "true";
  await change(formData, { is_active: active }, active ? "Name activated." : "Name deactivated.");
}
