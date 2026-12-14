import { t } from "@/locale";
import { backgroundLabels, type Background } from "./backgroundCatalog";

export { effects, type Background, type Effect } from "./backgroundCatalog";

export function backgroundName(name: Background) {
  if (name === "solid") return t("纯色", "Solid");
  if (name === "photo") return t("相册图片", "Photo");
  return t(backgroundLabels[name], name.replace(/([a-z])([A-Z])|([A-Z])([A-Z][a-z])/g, "$1$3 $2$4"));
}
