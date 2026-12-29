const formats: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", avif: "image/avif", mp4: "video/mp4", m4v: "video/mp4",
  mov: "video/quicktime", webm: "video/webm",
};

export function mediaType(name: string) {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return Object.hasOwn(formats, extension) ? formats[extension] : undefined;
}

export function imageName(file: File) {
  const extension = Object.keys(formats).find((key) => formats[key] === file.type && file.type.startsWith("image/"));
  if (!extension) return;
  return mediaType(file.name) === file.type ? file.name : `Screenshot.${extension}`;
}

export function matchesMedia(type: string, bytes: Uint8Array) {
  const header = String.fromCharCode(...bytes.slice(0, 512));
  const brand = header.slice(4, 12);
  switch (type) {
    case "image/png": return header.startsWith("\x89PNG\r\n\x1a\n");
    case "image/jpeg": return header.startsWith("\xff\xd8\xff");
    case "image/gif": return /^GIF8[79]a/.test(header);
    case "image/webp": return header.startsWith("RIFF") && header.slice(8, 12) === "WEBP";
    case "image/avif": return /^ftypavi[fs]/.test(brand);
    case "video/mp4": return /^ftyp(isom|iso\d|mp4[12]|avc1|M4V |dash|MSNV)/.test(brand);
    case "video/quicktime": return brand === "ftypqt  ";
    case "video/webm": return header.startsWith("\x1a\x45\xdf\xa3") && header.includes("webm");
    default: return false;
  }
}

export const imageId = (url: string) => /^\/attachments\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.exec(url)?.[1];
export const imagePath = (id: string) => `/attachments/${id}`;
