/**
 * Turns a photo someone picked into a small JPEG data URL, so it can be kept on the page itself.
 * Resolves null when the file is not a picture the browser can read.
 */
export async function shrinkPhoto(file: File): Promise<string | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // Try smaller sizes until the picture is light enough to keep on the page.
  for (const [longest, quality] of [[1000, 0.8], [800, 0.72], [600, 0.65]] as const) {
    const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length < 350_000 || longest === 600) {
      bitmap.close();
      return url;
    }
  }
  bitmap.close();
  return null;
}
