import type { Metadata } from "next";
import { ArticleAuthorizationView } from "@/components/article-authorization-view";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title:"Neverejná autorizácia článku",
  robots:{index:false,follow:false,noarchive:true},
  referrer:"no-referrer",
};
export default function AuthorizationPage() { return <ArticleAuthorizationView/>; }
