import "server-only";

import { AccessToken } from "livekit-server-sdk";

export function getLiveKitServerConfig() {
  const url = process.env.LIVEKIT_URL?.trim();
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!url || !apiKey || !apiSecret) return null;
  return { url, apiKey, apiSecret };
}

export async function createTelemedicineAccessToken(input: {
  roomName: string;
  identity: string;
  name: string;
  role: 'professional' | 'patient' | 'assistant' | 'guest';
  ttlSeconds?: number;
}): Promise<{ token: string; url: string }> {
  const cfg = getLiveKitServerConfig();
  if (!cfg) throw new Error('LiveKit nao configurado no ambiente.');

  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity: input.identity,
    name: input.name,
    ttl: input.ttlSeconds ?? 60 * 60,
  });

  const canPublish = true;
  const canSubscribe = true;
  const roomAdmin = input.role === 'professional';

  at.addGrant({
    roomJoin: true,
    room: input.roomName,
    canPublish,
    canSubscribe,
    canPublishData: true,
    roomAdmin,
  });

  const token = await at.toJwt();
  return { token, url: cfg.url };
}
