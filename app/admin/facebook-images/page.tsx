import { redirect } from "next/navigation";

// Notifications delivered before the route was corrected still contain this URL.
export default function LegacyFacebookImagesPage() {
  redirect("/admin/facebook-obrazky");
}
