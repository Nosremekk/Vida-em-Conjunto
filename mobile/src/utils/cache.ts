import { Platform } from 'react-native';

import { storage } from './storage';

const memoryCache = new Map<string, string>();
const CACHE_PREFIX = 'diario_cache_v1_';

export async function setCached<T>(key: string, value: T): Promise<void> {
  const fullKey = `${CACHE_PREFIX}${key}`;
  try {
    const serialized = JSON.stringify(value);
    memoryCache.set(fullKey, serialized);
    if (Platform.OS === 'web' || serialized.length <= 1800) {
      await storage.setItem(fullKey, serialized);
    }
  } catch {
    // Nunca quebra o fluxo principal se o cache falhar
  }
}

export async function getCached<T>(key: string): Promise<T | null> {
  const fullKey = `${CACHE_PREFIX}${key}`;
  const mem = memoryCache.get(fullKey);
  if (mem) {
    try {
      return JSON.parse(mem) as T;
    } catch {
      return null;
    }
  }
  try {
    const raw = await storage.getItem(fullKey);
    if (!raw) return null;
    memoryCache.set(fullKey, raw);
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function isNetworkFailure(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('conectar') ||
    msg.includes('timeout') ||
    msg.includes('offline')
  );
}
