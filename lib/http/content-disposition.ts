export function attachmentContentDisposition(filename: string): string {
  const fullName = filename.toWellFormed();
  const asciiName = fullName
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e]/g, "");

  const extension = asciiName.match(/\.[a-z0-9]+$/i)?.[0] ?? "";
  const stem = asciiName.slice(0, asciiName.length - extension.length);
  const fallbackName = stem.trim() ? asciiName : `download${extension}`;
  const quotedName = fallbackName.replace(/["\\]/g, "\\$&");
  const encodedName = encodeURIComponent(fullName || fallbackName).replace(
    /['()*]/g,
    (character) => "%" + character.charCodeAt(0).toString(16).toUpperCase(),
  );

  return `attachment; filename="${quotedName}"; filename*=UTF-8''${encodedName}`;
}
