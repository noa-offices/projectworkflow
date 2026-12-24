"use client";

import { useEffect, useRef, useState } from "react";

import {
  CLIENT_AUTOFILL_FIELDS,
  planClientAutofill,
  type ClientAutofillSource,
  type ClientAutofillValues,
} from "@/lib/quotations/client-autofill";

type FormField = HTMLInputElement | HTMLTextAreaElement;

/**
 * Sits under the create form's Client dropdown and fills the contact fields from
 * the chosen client. The inputs stay uncontrolled: this writes into them.
 */
export function ClientAutofill({ clients }: { clients: (ClientAutofillSource & { id: string })[] }) {
  const anchor = useRef<HTMLParagraphElement>(null);
  const autofilled = useRef<ClientAutofillValues>({});
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const form = anchor.current?.closest("form");
    if (!form) return;

    const field = (name: string) => form.querySelector<FormField>(`[name="${name}"]`);

    // The address hint is only true while the field still holds the client's address.
    const showAddressHint = () => {
      const hint = form.querySelector<HTMLElement>("[data-client-address-hint]");
      const address = autofilled.current.project_address;
      if (hint) hint.hidden = address === undefined || field("project_address")?.value !== address;
    };

    const apply = () => {
      const clientId = form.querySelector<HTMLSelectElement>('select[name="client_id"]')?.value;
      const values: ClientAutofillValues = {};
      for (const name of CLIENT_AUTOFILL_FIELDS) values[name] = field(name)?.value;

      const plan = planClientAutofill({
        client: clients.find((client) => client.id === clientId) ?? null,
        values,
        autofilled: autofilled.current,
      });

      const written: FormField[] = [];
      autofilled.current = plan.autofilled;
      for (const name of CLIENT_AUTOFILL_FIELDS) {
        const input = field(name);
        const value = plan.writes[name];
        if (!input || value === undefined) continue;
        input.value = value;
        // Remember what the input really holds; the browser may normalise it.
        if (plan.autofilled[name] !== undefined) autofilled.current[name] = input.value;
        written.push(input);
      }
      for (const input of written) input.dispatchEvent(new Event("input", { bubbles: true }));

      setMessage(plan.message);
      showAddressHint();
    };

    const onChange = (event: Event) => {
      if ((event.target as HTMLSelectElement).name === "client_id") apply();
    };
    const onInput = (event: Event) => {
      if ((event.target as FormField).name === "project_address") showAddressHint();
    };
    const onReset = () => {
      autofilled.current = {};
      setMessage(null);
      showAddressHint();
    };

    form.addEventListener("change", onChange);
    form.addEventListener("input", onInput);
    form.addEventListener("reset", onReset);
    apply(); // a client can already be selected, e.g. right after creating one

    return () => {
      form.removeEventListener("change", onChange);
      form.removeEventListener("input", onInput);
      form.removeEventListener("reset", onReset);
    };
  }, [clients]);

  return (
    <p ref={anchor} role="status" className={message ? "mt-1 text-xs text-emerald-900" : undefined}>
      {message}
    </p>
  );
}
