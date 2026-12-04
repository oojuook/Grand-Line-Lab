import {SetupError} from '../env';

// Minimal structural types compatible with Vercel's Node request/response.
export type ApiRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  url?: string;
  [Symbol.asyncIterator]?: () => AsyncIterator<unknown>;
};
export type ApiResponse = {
  status(code: number): ApiResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
  end(chunk?: unknown): void;
};

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: Record<string, unknown>;
  constructor(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

// Hard body caps keep a hostile client from exhausting memory or Firestore cost.
export const MAX_JSON_BYTES = 128 * 1024;
export const MAX_RAW_BYTES = 1024 * 1024;

const pick = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

export const header = (req: ApiRequest, name: string): string | undefined => pick(req.headers[name.toLowerCase()]);

const contentLength = (req: ApiRequest): number | null => {
  const raw = header(req, 'content-length');
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
};

const assertNotTooLarge = (req: ApiRequest, limit: number): void => {
  const length = contentLength(req);
  if (length !== null && length > limit) throw new HttpError(413, 'payload_too_large', 'Request body is too large.');
};

export function publicError(error: unknown): {status: number; body: Record<string, unknown>} {
  if (error instanceof SetupError) return {status: 503, body: {error: 'setup_incomplete', code: error.publicCode}};
  if (error instanceof HttpError) return {status: error.status, body: {error: error.code, message: error.message, ...error.extra}};
  // Log the error *class* only: Stripe/Firebase messages can embed secrets,
  // tokens, e-mail addresses or request payloads.
  console.error('API failure', error instanceof Error ? error.name : 'unknown');
  return {status: 500, body: {error: 'internal_error'}};
}

export function send(res: ApiResponse, status: number, body: Record<string, unknown>, extraHeaders: Record<string, string> = {}): void {
  for (const [name, value] of Object.entries({...extraHeaders, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})) res.setHeader(name, value);
  res.status(status).json(body);
}

export function requireMethod(req: ApiRequest, method: string): void {
  if ((req.method ?? 'GET').toUpperCase() !== method) throw new HttpError(405, 'method_not_allowed', `Use ${method}.`);
}

// Same-origin CSRF defence for authenticated POSTs: the browser Origin must be
// exactly APP_ORIGIN. Webhooks are exempt because they are signature-verified.
export function requireOrigin(req: ApiRequest, appOrigin: string): void {
  const origin = header(req, 'origin');
  if (!origin || origin !== appOrigin) throw new HttpError(403, 'origin_rejected', 'Request origin is not allowed.');
}

export async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  assertNotTooLarge(req, MAX_JSON_BYTES);
  const text = await readText(req, MAX_JSON_BYTES);
  if (!text) throw new HttpError(400, 'invalid_json', 'Request body must be JSON.');
  let parsed: unknown;
  try { parsed = JSON.parse(text); }
  catch { throw new HttpError(400, 'invalid_json', 'Request body must be JSON.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new HttpError(400, 'invalid_json', 'Request body must be a JSON object.');
  return parsed as Record<string, unknown>;
}

async function readText(req: ApiRequest, limit: number): Promise<string> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    const text = JSON.stringify(req.body);
    if (Buffer.byteLength(text, 'utf8') > limit) throw new HttpError(413, 'payload_too_large', 'Request body is too large.');
    return text;
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > limit) throw new HttpError(413, 'payload_too_large', 'Request body is too large.');
    return req.body;
  }
  if (!req[Symbol.asyncIterator]) throw new HttpError(400, 'invalid_json', 'Request body must be JSON.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as unknown as AsyncIterable<unknown>) {
    const buffer = Buffer.from(chunk as Buffer);
    size += buffer.length;
    if (size > limit) throw new HttpError(413, 'payload_too_large', 'Request body is too large.');
    chunks.push(buffer);
  }
  // Decode once: a Chinese character/emoji can straddle arbitrary HTTP chunks.
  return Buffer.concat(chunks, size).toString('utf8');
}

// Raw body is required for Stripe signature verification.
export async function readRawBody(req: ApiRequest): Promise<Buffer> {
  assertNotTooLarge(req, MAX_RAW_BYTES);
  // Vercel's body helper is a lazy JSON getter. NEVER access it before reading
  // IncomingMessage: doing so destroys the bytes required by Stripe signatures.
  if (req[Symbol.asyncIterator]) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as unknown as AsyncIterable<unknown>) {
      const buffer = Buffer.from(chunk as Buffer);
      size += buffer.length;
      if (size > MAX_RAW_BYTES) throw new HttpError(413, 'payload_too_large', 'Request body is too large.');
      chunks.push(buffer);
    }
    return Buffer.concat(chunks);
  }
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > MAX_RAW_BYTES) throw new HttpError(413, 'payload_too_large', 'Request body is too large.');
    return req.body;
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_RAW_BYTES) throw new HttpError(413, 'payload_too_large', 'Request body is too large.');
    return Buffer.from(req.body, 'utf8');
  }
  throw new HttpError(400, 'invalid_body', 'Raw request body is required.');
}
