import { randomUUID } from "node:crypto";
import { unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { spawn } from "node:child_process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

function ocrMiddleware(req, res, next) {
  if (req.method !== "POST" || req.url !== "/api/ocr") {
    next();
    return;
  }

  const chunks = [];
  let bytes = 0;
  req.on("data", (chunk) => {
    bytes += chunk.length;
    if (bytes > MAX_UPLOAD_BYTES) {
      res.writeHead(413, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "The document exceeds the 100 MB upload limit." }));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => {
    if (res.writableEnded) return;
    const originalName = decodeURIComponent(req.headers["x-ocr-filename"] || "document");
    const safeName = originalName.replace(/[^a-zA-Z0-9_.-]/g, "_");
    const extension = extname(safeName).toLowerCase();
    if (![".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".webp"].includes(extension)) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Choose a PDF or supported image file." }));
      return;
    }

    const tempPath = join(tmpdir(), `indra-ocr-${randomUUID()}${extension}`);
    try {
      writeFileSync(tempPath, Buffer.concat(chunks));
    } catch {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "The document could not be saved temporarily." }));
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });

    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    send("progress", { percent: 8, label: "Preparing document" });

    const child = spawn(
      "indra-ocr",
      [tempPath, "--format", "text", "--mode", "ocr", "--cores", "1"],
      { stdio: ["ignore", "pipe", "pipe"] },
    );

    let stdout = "";
    let stderr = "";
    let lastPercent = 8;
    let synthPercent = 18;

    const processingTimer = setInterval(() => {
      synthPercent = Math.min(synthPercent + 1, 88);
      if (synthPercent > lastPercent) {
        lastPercent = synthPercent;
        send("progress", { percent: lastPercent, label: "Running OCR" });
      }
    }, 1800);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      const percentMatches = [...chunk.toString().matchAll(/(\d{1,3})%/g)];
      if (percentMatches.length) {
        const downloadPercent = Number(percentMatches.at(-1)[1]);
        if (downloadPercent <= 100) {
          const mappedPercent = 12 + Math.round(downloadPercent * 0.68);
          if (mappedPercent > lastPercent) {
            lastPercent = mappedPercent;
            send("progress", {
              percent: lastPercent,
              label: "Downloading OCR models",
            });
          }
        }
      }
    });

    child.on("error", (error) => {
      clearInterval(processingTimer);
      send("error", { error: `Indra OCR could not start: ${error.message}` });
      try {
        unlinkSync(tempPath);
      } catch {}
      res.end();
    });

    child.on("close", (code) => {
      clearInterval(processingTimer);
      try {
        unlinkSync(tempPath);
      } catch {}

      if (code !== 0) {
        const detail = stderr.trim();
        send("error", {
          error: detail
            ? `Indra OCR failed: ${detail.slice(0, 600)}`
            : "Indra OCR failed to process the document.",
        });
        res.end();
        return;
      }

      const text = stdout.trim();
      if (!text) {
        send("error", { error: "No readable text was found in the document." });
        res.end();
        return;
      }

      send("progress", { percent: 100, label: "OCR complete" });
      send("complete", { filename: safeName, text: text.slice(0, 200000) });
      res.end();
    });
  });
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: "indra-ocr-api",
      configureServer(server) {
        server.middlewares.use(ocrMiddleware);
      },
      configurePreviewServer(server) {
        server.middlewares.use(ocrMiddleware);
      },
    },
  ],
});
