import "server-only";

export interface MetaSendResponse {
  messages?: Array<{ id?: string }>;
  error?: { message?: string; code?: number; error_subcode?: number; type?: string };
}

export interface MetaClientConfig {
  accessToken: string;
  phoneNumberId: string;
  apiVersion?: string;
}

function apiVersion(config: MetaClientConfig): string {
  return (config.apiVersion || process.env.META_GRAPH_API_VERSION || "v25.0").trim();
}

function baseUrl(config: MetaClientConfig): string {
  return `https://graph.facebook.com/${apiVersion(config)}/${encodeURIComponent(config.phoneNumberId)}`;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function shouldRetry(status: number): boolean {
  return status === 429 || status >= 500;
}

function retryDelayMs(response: Response, attempt: number): number {
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 30_000);
  }
  return 400 * attempt;
}

async function postJson(
  config: MetaClientConfig,
  path: string,
  payload: unknown,
): Promise<{ ok: boolean; status: number; data: MetaSendResponse }> {
  const url = `${baseUrl(config)}/${path}`;
  const maxAttempts = 3;
  let last: { ok: boolean; status: number; data: MetaSendResponse } = {
    ok: false,
    status: 0,
    data: {},
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
      const data = (await response.json().catch(() => ({}))) as MetaSendResponse;
      last = { ok: response.ok, status: response.status, data };
      if (response.ok || !shouldRetry(response.status) || attempt === maxAttempts) {
        return last;
      }
      await sleep(retryDelayMs(response, attempt));
      continue;
    } catch (error) {
      last = {
        ok: false,
        status: 0,
        data: { error: { message: error instanceof Error ? error.message : "falha de rede" } },
      };
      if (attempt === maxAttempts) return last;
      await sleep(400 * attempt);
    }
  }
  return last;
}

export async function sendTextMessage(
  config: MetaClientConfig,
  input: { to: string; body: string; previewUrl?: boolean },
): Promise<{ ok: boolean; status: number; providerMessageId?: string; error?: string; errorCode?: string | number }> {
  const result = await postJson(config, "messages", {
    messaging_product: "whatsapp",
    to: input.to,
    type: "text",
    text: { preview_url: Boolean(input.previewUrl), body: input.body },
  });
  const providerMessageId = result.data.messages?.[0]?.id;
  if (result.ok && providerMessageId) {
    return { ok: true, status: result.status, providerMessageId };
  }
  return {
    ok: false,
    status: result.status,
    error: result.data.error?.message ?? `HTTP ${result.status}`,
    errorCode: result.data.error?.code,
  };
}

export async function sendTemplateMessage(
  config: MetaClientConfig,
  input: { to: string; templateName: string; languageCode?: string; components?: unknown[] },
): Promise<{ ok: boolean; status: number; providerMessageId?: string; error?: string; errorCode?: string | number }> {
  const result = await postJson(config, "messages", {
    messaging_product: "whatsapp",
    to: input.to,
    type: "template",
    template: {
      name: input.templateName,
      language: { code: (input.languageCode ?? "pt_BR").replace("-", "_") },
      ...(input.components?.length ? { components: input.components } : {}),
    },
  });
  const providerMessageId = result.data.messages?.[0]?.id;
  if (result.ok && providerMessageId) {
    return { ok: true, status: result.status, providerMessageId };
  }
  return {
    ok: false,
    status: result.status,
    error: result.data.error?.message ?? `HTTP ${result.status}`,
    errorCode: result.data.error?.code,
  };
}


export interface MetaPhoneNumberInfo {
  id?: string;
  display_phone_number?: string;
  verified_name?: string;
  code_verification_status?: string;
}

/** Leitura segura para teste de conexao. Nao envia mensagem. */
export async function getPhoneNumberInfo(
  config: MetaClientConfig,
): Promise<{ ok: boolean; status: number; data?: MetaPhoneNumberInfo; error?: string; errorCode?: string | number }> {
  const url = `https://graph.facebook.com/${apiVersion(config)}/${encodeURIComponent(config.phoneNumberId)}?fields=id,display_phone_number,verified_name,code_verification_status`;
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${config.accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await response.json().catch(() => ({}))) as MetaPhoneNumberInfo & { error?: { message?: string; code?: number } };
    if (!response.ok) {
      return { ok: false, status: response.status, error: data.error?.message ?? `HTTP ${response.status}`, errorCode: data.error?.code };
    }
    return { ok: true, status: response.status, data: { id: data.id, display_phone_number: data.display_phone_number, verified_name: data.verified_name, code_verification_status: data.code_verification_status } };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : "falha de rede" };
  }
}
