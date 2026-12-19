import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  FilterError,
  buildDashboard,
  parseDashboardFilters,
} from "./analytics.js";
import { reconcileUsage, type ReconciledDataset } from "./usage.js";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_DATA_FILE = path.join(ROOT_DIR, "service-usage.json");
const DEFAULT_PUBLIC_DIR = path.join(ROOT_DIR, "public");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
};

const COMMON_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy":
    "default-src 'self'; base-uri 'none'; form-action 'self'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'",
};

export interface ServerOptions {
  publicDir?: string;
}

export async function loadDatasetFromFile(filePath: string): Promise<ReconciledDataset> {
  const text = await readFile(filePath, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`Could not parse ${filePath} as JSON: ${(error as Error).message}`);
  }
  return reconcileUsage(parsed);
}

function sendJson(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const body = JSON.stringify(payload);
  const headers: Record<string, string | number> = {
    ...COMMON_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    ...extraHeaders,
  };
  res.writeHead(status, headers);
  if (req.method === "HEAD") res.end();
  else res.end(body);
}

function sendText(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  text: string,
  extraHeaders: Record<string, string> = {},
): void {
  const headers: Record<string, string | number> = {
    ...COMMON_HEADERS,
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store",
    ...extraHeaders,
  };
  res.writeHead(status, headers);
  if (req.method === "HEAD") res.end();
  else res.end(text);
}

function handleApi(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  dataset: ReconciledDataset,
): void {
  if (url.pathname === "/api/health") {
    sendJson(req, res, 200, {
      status: "ok",
      dates: dataset.dates.length,
      services: dataset.services.length,
      cleanRows: dataset.quality.counts.cleanRows,
    });
    return;
  }

  if (url.pathname === "/api/dashboard") {
    try {
      const filters = parseDashboardFilters(
        {
          from: url.searchParams.get("from"),
          to: url.searchParams.get("to"),
          service: url.searchParams.get("service"),
          q: url.searchParams.get("q"),
        },
        dataset,
      );
      sendJson(req, res, 200, buildDashboard(dataset, filters));
    } catch (error) {
      if (error instanceof FilterError) {
        sendJson(req, res, 400, { error: error.message, field: error.field });
        return;
      }
      throw error;
    }
    return;
  }

  sendJson(req, res, 404, { error: "API route not found." });
}

async function handleStatic(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  publicDir: string,
): Promise<void> {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    sendText(req, res, 400, "Bad request");
    return;
  }

  if (decodedPath.includes("\0")) {
    sendText(req, res, 400, "Bad request");
    return;
  }

  const relativePath = decodedPath.replace(/^\/+/, "");
  const requested = relativePath === "" ? "index.html" : relativePath;
  const publicRoot = path.resolve(publicDir);
  const filePath = path.resolve(publicRoot, requested);
  const relativeToRoot = path.relative(publicRoot, filePath);

  if (
    relativeToRoot.startsWith("..") ||
    path.isAbsolute(relativeToRoot) ||
    relativeToRoot.split(path.sep).some((segment) => segment.startsWith("."))
  ) {
    sendText(req, res, 404, "Not found");
    return;
  }

  let fileInfo;
  try {
    fileInfo = await stat(filePath);
  } catch {
    sendText(req, res, 404, "Not found");
    return;
  }

  if (!fileInfo.isFile()) {
    sendText(req, res, 404, "Not found");
    return;
  }

  const extension = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[extension] ?? "application/octet-stream";
  const body = await readFile(filePath);
  const cacheControl = extension === ".woff2" ? "public, max-age=86400" : "no-cache";
  const headers: Record<string, string | number> = {
    ...COMMON_HEADERS,
    "Content-Type": contentType,
    "Content-Length": body.byteLength,
    "Cache-Control": cacheControl,
  };

  res.writeHead(200, headers);
  if (req.method === "HEAD") res.end();
  else res.end(body);
}

export function createRequestHandler(
  dataset: ReconciledDataset,
  options: ServerOptions = {},
): (req: IncomingMessage, res: ServerResponse) => void {
  const publicDir = options.publicDir ?? DEFAULT_PUBLIC_DIR;

  return (req, res) => {
    void (async () => {
      try {
        const method = req.method ?? "GET";
        const url = new URL(req.url ?? "/", "http://localhost");

        if (method !== "GET" && method !== "HEAD") {
          const headers: Record<string, string> = { Allow: "GET, HEAD" };
          if (url.pathname.startsWith("/api/")) {
            sendJson(req, res, 405, { error: "Method not allowed." }, headers);
          } else {
            sendText(req, res, 405, "Method not allowed", headers);
          }
          return;
        }

        if (url.pathname.startsWith("/api/")) {
          handleApi(req, res, url, dataset);
          return;
        }

        await handleStatic(req, res, url, publicDir);
      } catch (error) {
        console.error("Request failed:", error);
        if (!res.headersSent) {
          sendJson(req, res, 500, { error: "Internal server error." });
        } else {
          res.end();
        }
      }
    })();
  };
}

export function createServer(
  dataset: ReconciledDataset,
  options: ServerOptions = {},
): Server {
  return createHttpServer(createRequestHandler(dataset, options));
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 3000;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT "${raw}". Use an integer from 0 to 65535.`);
  }
  return port;
}

async function main(): Promise<void> {
  const dataFile = process.env.DATA_FILE
    ? path.resolve(process.cwd(), process.env.DATA_FILE)
    : DEFAULT_DATA_FILE;
  const publicDir = process.env.PUBLIC_DIR
    ? path.resolve(process.cwd(), process.env.PUBLIC_DIR)
    : DEFAULT_PUBLIC_DIR;
  const host = process.env.HOST?.trim() || "127.0.0.1";
  const port = parsePort(process.env.PORT);

  const dataset = await loadDatasetFromFile(dataFile);
  const server = createServer(dataset, { publicDir });

  server.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${port} is already in use. Try PORT=3001 npm start.`);
    } else {
      console.error("Server error:", error.message);
    }
    process.exitCode = 1;
  });

  server.listen(port, host, () => {
    const address = server.address();
    const activePort = typeof address === "object" && address ? address.port : port;
    const shownHost = host === "0.0.0.0" || host === "::" ? "localhost" : host;
    console.log(`First Ten ops brief running at http://${shownHost}:${activePort}`);
    console.log(
      `Loaded ${dataset.quality.counts.cleanRows} clean rows across ${dataset.dates.length} days and ${dataset.services.length} services.`,
    );
  });
}

const entryPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryPath) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
