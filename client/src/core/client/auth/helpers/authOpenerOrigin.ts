import { PromisifiedStorage } from "coral-framework/lib/storage";

export const AUTH_OPENER_ORIGIN_STORAGE_KEY = "authOpenerOrigin";

export async function persistAuthOpenerOrigin(
  sessionStorage: PromisifiedStorage,
  origin: string
) {
  await sessionStorage.setItem(AUTH_OPENER_ORIGIN_STORAGE_KEY, origin);
}

export async function readAuthOpenerOrigin(
  sessionStorage: PromisifiedStorage
): Promise<string | null> {
  const origin = await sessionStorage.getItem(AUTH_OPENER_ORIGIN_STORAGE_KEY);
  return origin || null;
}
