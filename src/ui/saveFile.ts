/** Hand a file to the person. Returns '' when it went through (or they said no), otherwise a short reason to show. */
export async function saveFile(filename: string, data: string | Blob): Promise<string> {
  const claude = (window as unknown as { claude?: { use(n: string): Promise<{ save(r: { filename: string; data: string | Blob }): Promise<unknown> } | null> } }).claude;
  if (!claude) { // an ordinary web page: a plain download
    const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data]) : data), a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return '';
  }
  // Inside a Claude page a download has to go through Claude.
  const d = await Promise.race([claude.use('downloads'), new Promise<null>(r => setTimeout(r, 4000, null))]);
  if (!d) return 'Files cannot be saved from here.';
  try { await d.save({ filename, data }); return ''; } catch (e) {
    const code = (e as { code?: string }).code;
    return code === 'declined' ? '' : code === 'rejected_extension' ? 'Claude does not allow this kind of file. Use the picture, or the backup.' : 'The file could not be saved. Try again.';
  }
}
