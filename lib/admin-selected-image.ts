import type { AdminImageInput } from "./admin-media-selection.ts";
import type {ChangeEvent} from "react";
export function adminSelectedImage(value: AdminImageInput | ChangeEvent<HTMLInputElement>): AdminImageInput | null {
  if ("target" in value) {
    const file=value.target.files?.[0]??null;
    value.target.value="";
    return file;
  }
  return value;
}
