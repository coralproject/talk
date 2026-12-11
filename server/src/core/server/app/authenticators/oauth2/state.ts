import cookie from "cookie";
import crypto from "crypto";
import { Request, Response } from "express";

import { REDIRECT_TO_PARAM } from "coral-common/common/lib/constants";

const COOKIE_NAME = "oauth2:state";
const SENTINEL_ORIGIN = "https://coral.invalid";

export interface StateData {
  redirectTo: string;
}

export function validateRedirectTo(redirectTo: unknown): string {
  if (typeof redirectTo !== "string" || redirectTo.length === 0) {
    throw new Error("invalid redirect parameter");
  }

  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f\\#]/.test(redirectTo) || !/^\/(?!\/)/.test(redirectTo)) {
    throw new Error("invalid redirect parameter");
  }

  let parsed: URL;
  try {
    parsed = new URL(redirectTo, SENTINEL_ORIGIN);
  } catch {
    throw new Error("invalid redirect parameter");
  }

  if (
    parsed.origin !== SENTINEL_ORIGIN ||
    !parsed.pathname.startsWith("/") ||
    parsed.pathname.startsWith("//")
  ) {
    throw new Error("invalid redirect parameter");
  }

  return `${parsed.pathname}${parsed.search}`;
}

function createState(data: StateData) {
  const key = crypto
    .randomBytes(12)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  const state = JSON.stringify({ [key]: data });

  return { state, key };
}

export function storeState(
  req: Request,
  res: Response,
  secure: boolean
): string {
  // Unpack the redirection.
  const { [REDIRECT_TO_PARAM]: rawRedirectTo } = req.query;
  const redirectTo = validateRedirectTo(rawRedirectTo);

  const { state, key } = createState({ redirectTo });

  res.cookie(COOKIE_NAME, state, {
    httpOnly: true,
    secure,
    sameSite: "lax",
  });

  return key;
}

export function verifyState(req: Request, res: Response, secure: boolean) {
  // Get the state from the cookie that's on the request.
  const header = req.headers.cookie;
  if (typeof header !== "string" || header.length === 0) {
    throw new Error("missing state cookie");
  }

  // Parse the cookie header.
  const cookies = cookie.parse(header);

  // Pull the state from the cookie.
  const stateString = cookies[COOKIE_NAME];
  if (!stateString || typeof stateString !== "string") {
    throw new Error("missing state cookie");
  }

  // Clear the cookie (because we're done with it now).
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: "lax",
  });

  let state: Partial<Record<string, StateData>>;

  // We expect that the state data is JSON encoded.
  try {
    state = JSON.parse(stateString);
  } catch {
    throw new Error("state data is corrupted");
  }

  // Get the nonce that's stored on the query.
  const { state: key } = req.query;
  if (!key || typeof key !== "string") {
    throw new Error("missing state parameter");
  }

  // Try to get the data from the state using the query key.
  const data = state[key];

  if (!data) {
    throw new Error("state mismatch");
  }

  const redirectTo = validateRedirectTo(data.redirectTo);

  return {
    ...data,
    redirectTo,
  };
}
