export const documentVisibilityFieldMarker = "visibility_fields";

export const allSpecificationVisibilityOffMessage =
  "Specification settings were not saved because every option was switched off. Please check at least one option.";

export function specificationVisibilityFieldName(key: string) {
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

export function mergeSubmittedDocumentVisibility(
  formData: FormData,
  saved: Record<string, unknown>,
  defaults: Record<string, boolean>,
  fieldName: (key: string) => string,
  preventAllOff = false,
) {
  const declared = new Set(formData.getAll(documentVisibilityFieldMarker));
  const keys = Object.keys(defaults);
  const edits: Record<string, boolean> = {};
  for (const key of keys) {
    const name = fieldName(key);
    if (declared.has(name)) edits[key] = formData.get(name) === "on";
  }

  const values = { ...saved, ...edits };
  const isVisible = (key: string, settings: Record<string, unknown>) =>
    typeof settings[key] === "boolean" ? settings[key] : defaults[key];
  const allOffRejected = preventAllOff &&
    keys.some((key) => isVisible(key, saved)) &&
    !keys.some((key) => isVisible(key, values));
  return { values: allOffRejected ? saved : values, allOffRejected };
}
