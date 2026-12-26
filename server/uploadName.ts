// Multipart filenames sent by browsers as UTF-8 may arrive decoded as Latin-1.
export function decodeUploadName(name: string): string {
  if (/[^\u0000-\u00ff]/u.test(name)) return name;
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('\ufffd') ? name : decoded;
}
