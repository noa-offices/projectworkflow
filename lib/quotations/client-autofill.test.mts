import assert from "node:assert/strict";
import { test } from "node:test";

import { planClientAutofill, type ClientAutofillSource } from "./client-autofill";

const apex: ClientAutofillSource = {
  company_name: "Apex Luxury Retail LLC",
  contact_person: "Sara",
  phone: "050 111",
  email: "sara@apex.test",
  city: "Dubai",
  address: "Unit 4, Al Quoz",
};

const beta: ClientAutofillSource = {
  company_name: "Beta LLC",
  contact_person: "Omar",
  phone: "050 222",
  email: "omar@beta.test",
  city: "Sharjah",
  address: "Industrial 2",
};

const apexValues = {
  contact_name: "Sara",
  contact_phone: "050 111",
  contact_email: "sara@apex.test",
  location: "Dubai",
  project_address: "Unit 4, Al Quoz",
};

test("an empty form takes all five saved details", () => {
  const plan = planClientAutofill({ client: apex, values: {}, autofilled: {} });

  assert.deepEqual(plan.writes, apexValues);
  assert.deepEqual(plan.autofilled, apexValues);
  assert.equal(
    plan.message,
    'Filled from client "Apex Luxury Retail LLC": contact, phone, email, location, project address. You can edit any of these.',
  );
});

test("only saved columns are filled and listed", () => {
  const plan = planClientAutofill({
    client: { company_name: "Partial LLC", phone: "050 333", city: "Ajman", email: null, address: "" },
    values: {},
    autofilled: {},
  });

  assert.deepEqual(plan.writes, { contact_phone: "050 333", location: "Ajman" });
  assert.equal(plan.message, 'Filled from client "Partial LLC": phone, location. You can edit any of these.');
});

test("a client with no saved details fills nothing and says so", () => {
  const plan = planClientAutofill({ client: { company_name: "Bare LLC" }, values: {}, autofilled: {} });

  assert.deepEqual(plan.writes, {});
  assert.equal(
    plan.message,
    "This client has no saved contact details. Please type them in, or add them on the Clients page.",
  );
});

test("a typed value survives a change of client while the auto-filled ones are replaced", () => {
  const plan = planClientAutofill({
    client: beta,
    values: { ...apexValues, contact_name: "Typed Person" },
    autofilled: apexValues,
  });

  assert.deepEqual(plan.writes, {
    contact_phone: "050 222",
    contact_email: "omar@beta.test",
    location: "Sharjah",
    project_address: "Industrial 2",
  });
  assert.equal("contact_name" in plan.autofilled, false);
  assert.equal(
    plan.message,
    'Filled from client "Beta LLC": phone, email, location, project address. You can edit any of these.',
  );
});

test("a previous client's value does not stay when the new client has none", () => {
  const plan = planClientAutofill({
    client: { company_name: "Partial LLC", phone: "050 333" },
    values: apexValues,
    autofilled: apexValues,
  });

  assert.deepEqual(plan.writes, {
    contact_name: "",
    contact_phone: "050 333",
    contact_email: "",
    location: "",
    project_address: "",
  });
  assert.deepEqual(plan.autofilled, { contact_phone: "050 333" });
});

test("choosing no client clears only untouched auto-filled values", () => {
  const plan = planClientAutofill({
    client: null,
    values: { ...apexValues, location: "Typed place" },
    autofilled: apexValues,
  });

  assert.deepEqual(plan.writes, {
    contact_name: "",
    contact_phone: "",
    contact_email: "",
    project_address: "",
  });
  assert.deepEqual(plan.autofilled, {});
  assert.equal(plan.message, null);
});

test("values put there by something else, such as an opportunity, are kept", () => {
  const prefilled = {
    contact_name: "From opportunity",
    contact_phone: "1",
    contact_email: "o@x.test",
    location: "Site",
    project_address: "Plot 9",
  };
  const plan = planClientAutofill({ client: apex, values: prefilled, autofilled: {} });

  assert.deepEqual(plan.writes, {});
  assert.deepEqual(plan.autofilled, {});
  assert.equal(plan.message, null);
});

test("spaces only count as empty, in the form and on the client", () => {
  const plan = planClientAutofill({
    client: { company_name: "Spaces LLC", contact_person: "   ", phone: "  050 444  " },
    values: { contact_name: "  ", contact_phone: "   " },
    autofilled: {},
  });

  assert.deepEqual(plan.writes, { contact_phone: "050 444" });
});
