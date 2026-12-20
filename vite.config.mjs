import { defineConfig } from "vite";
import workbook from "./desktop/workbook.cjs";
function connect(server) {
  server.middlewares.use("/__fieldscale/workbook", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const host = req.headers.host;
    if (
      !/^127\.0\.0\.1:\d+$/.test(host) ||
      req.headers.origin !== "http://" + host ||
      req.method !== "POST" ||
      req.headers["x-fieldscale"] !== "quantity-1" ||
      req.headers["content-type"] !== "application/json"
    ) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      let length = 0;
      const parts = [];
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 8 * 1024 * 1024) throw Error();
        parts.push(chunk);
      }
      const bytes = await workbook.generate(Buffer.concat(parts).toString("utf8"));
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      res.end(bytes);
    } catch {
      res.writeHead(422);
      res.end();
    }
  });
}
export default defineConfig({
  server: {
    cors: false,
    fs: {
      deny: [
        "**/.git/**",
        "**/.verify/**",
        "**/local/**",
        "**/*.{xlsx,xlsm,fieldscale}",
        "**/.env*",
        "**/*.pem",
        "**/*.key",
      ],
    },
  },
  preview: { cors: false },
  plugins: [{ name: "local-quantity-workbook", configureServer: connect, configurePreviewServer: connect }],
});
