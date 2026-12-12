import { t } from "@/locale";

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
    throw new Error(t("请选择照片或位图。", "Choose a photo or bitmap."));
  }
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error(t("无法读取图片，请换一张 JPG、PNG 或 WebP 图片。", "Could not read this image. Try a JPG, PNG or WebP file."));
  }
  image.close();
  // Detach the original bytes from the Android picker's temporary file.
  // A landscape photo may need every pixel when cropped to a portrait screen.
  const blob = new Blob([await file.arrayBuffer()], { type: file.type });
  await wallpaperStore("readwrite", blob);
  return blob;
}
