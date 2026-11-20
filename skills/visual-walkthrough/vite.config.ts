import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { walkthroughSessions } from "./server/sessions.ts";

const port = Number(process.env.VISUAL_WALKTHROUGH_PORT || 5391);

export default defineConfig({
  plugins: [react(), walkthroughSessions(port)],
  server: { port, strictPort: true, host: "127.0.0.1" },
});
