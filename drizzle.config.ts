import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./drizzle",
  schema: [
    "./db/schema.ts",
    "./db/foundation-schema.ts",
    "./db/lost-found-dogs-schema.ts",
    "./db/adoption-schema.ts",
    "./db/help-organization-schema.ts",
    "./db/eshop-schema.ts",
    "./db/shop-orders-schema.ts",
    "./db/facebook-image-schema.ts",
  ],
  dialect: "sqlite",
});
