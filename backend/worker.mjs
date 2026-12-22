/**
 * worker.mjs — Cloudflare Workers entry point
 *
 * Uses Cloudflare's native `cloudflare:node` HTTP server adapter so the
 * Express app in index.ts runs directly on Cloudflare Workers.
 */

import { httpServerHandler } from "cloudflare:node";
import app from "./index.ts";

const PORT = 3000;

// Start Express on the virtualized Workers port
app.listen(PORT);

// Export the Cloudflare Workers fetch handler wired to that Express server
export default httpServerHandler({ port: PORT });
