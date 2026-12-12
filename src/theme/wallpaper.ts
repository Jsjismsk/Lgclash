// One private, durable copy, independent of temporary Android picker URLs.
function wallpaperStore(mode: IDBTransactionMode, change?: Blob | null) {
  return new Promise<Blob | null>((resolve, reject) => {
    const open = indexedDB.open("wallpaper", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("images");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("images", mode);
      const store = tx.objectStore("images");
      const read = mode === "readonly" ? store.get("current") : null;
      if (mode === "readwrite") {
        if (change) store.put(change, "current");
        else store.delete("current");
      }
      tx.oncomplete = () => resolve(read?.result ?? null);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}

export const loadWallpaper = () => wallpaperStore("readonly");
export const removeWallpaper = () => wallpaperStore("readwrite", null);

export async function saveWallpaper(file: File) {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
    throw new Error("请选择照片或位图。");
  }
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error("无法读取图片，请换一张 JPG、PNG 或 WebP 图片。");
  }
  try {
    const ratio = Math.min(1, 2560 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法处理图片，请换一张较小的图片。");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.9));
    if (!blob) throw new Error("图片转换失败，请换一张图片。");
    await wallpaperStore("readwrite", blob);
    return blob;
  } finally {
    image.close();
  }
}
