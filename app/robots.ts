import { env } from "cloudflare:workers";
import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";
import { shopRobotsDisallowPaths } from "@/lib/shop-robots";

const INTERNAL_CRAWL_PATHS = ["/admin/", "/api/", "/hladat", "/oblubene"];

export default function robots(): MetadataRoute.Robots {
  const bindings = env as unknown as { PSIPEDIA_PUBLIC_SHOP?: string };
  const disallow = [
    ...INTERNAL_CRAWL_PATHS,
    ...shopRobotsDisallowPaths(bindings.PSIPEDIA_PUBLIC_SHOP),
  ];
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow,
      },
      {
        userAgent: "Googlebot",
        allow: "/",
        disallow,
      },
      {
        userAgent: "Google-Extended",
        allow: "/",
        disallow,
      },
      {
        userAgent: "OAI-SearchBot",
        allow: "/",
        disallow,
      },
      {
        userAgent: "ChatGPT-User",
        allow: "/",
        disallow,
      },
      {
        userAgent: "GPTBot",
        disallow: "/",
      },
      {
        userAgent: "Claude-SearchBot",
        allow: "/",
        disallow,
      },
      {
        userAgent: "Claude-User",
        allow: "/",
        disallow,
      },
      {
        userAgent: "ClaudeBot",
        disallow: "/",
      },
    ],
    sitemap: [`${SITE_URL}/sitemap.xml`, `${SITE_URL}/news-sitemap.xml`],
    host: SITE_URL,
  };
}
