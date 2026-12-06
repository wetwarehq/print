import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          FACILITATOR_URL: "https://facilitator.test",
          PRINT_ADMIN_TOKEN: "test-admin",
          DISCORD_BOT_TOKEN: "test-discord",
          DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/1/test",
        },
      },
    }),
  ],
});
