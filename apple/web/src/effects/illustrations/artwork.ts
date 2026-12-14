import { translateCurrent } from "@/i18n"

export const dashboardArtOptions = [
  { value: "halftone", label: "Halftone Reveal" },
  { value: "dither", label: "Dither Veil" },
  { value: "strands", label: "Strands" },
] as const

export type DashboardArt = (typeof dashboardArtOptions)[number]["value"]
export type PhotoArt = Exclude<DashboardArt, "strands">
export type ArtImages = Partial<Record<PhotoArt, string>>

export async function readArtImage(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height) throw new Error(translateCurrent("图片尺寸无效。", "The image dimensions are invalid."))

    // Persist a decoded texture so the same image can be restored in either WebView.
    const scale = Math.min(1, 2048 / Math.max(width, height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext("2d")
    if (!context) throw new Error(translateCurrent("当前环境无法读取图片。", "This environment could not read the image."))
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL("image/webp", 0.93)
  } catch {
    throw new Error(translateCurrent("无法打开这张图片。请选择系统支持的图片文件。", "Could not open this image. Choose a supported image file."))
  } finally {
    URL.revokeObjectURL(url)
  }
}
