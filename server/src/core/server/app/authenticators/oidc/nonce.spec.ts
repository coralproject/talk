import express, { Request, Response } from "express";

import { storeNonce, verifyNonce } from "./nonce";

function createExpressResponse() {
  const headers: Record<string, string | string[]> = {};
  const res = Object.create(express.response) as Response;
  res.req = {} as Request;
  res.append = jest.fn((field: string, val: string | string[]) => {
    const key = field.toLowerCase();
    const prev = headers[key];
    headers[key] = prev
      ? Array.isArray(prev)
        ? prev.concat(val)
        : [prev, ...(Array.isArray(val) ? val : [val])]
      : val;
    return res;
  });
  return { res, headers };
}

describe("oidc nonce cookie", () => {
  it("uses a cookie name accepted by express/cookie serialization and round-trips", () => {
    const storeReq = {} as unknown as Request;
    const { res: storeRes, headers: storeHeaders } = createExpressResponse();

    const nonce = storeNonce(storeReq, storeRes, true);
    const setCookie = storeHeaders["set-cookie"];
    expect(typeof setCookie).toBe("string");
    expect(setCookie).toMatch(/^oidc_nonce=/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");

    const cookiePair = (setCookie as string).split(";")[0];
    const verifyReq = {
      headers: { cookie: cookiePair },
    } as unknown as Request;
    const { res: verifyRes, headers: verifyHeaders } = createExpressResponse();

    expect(() => verifyNonce(verifyReq, verifyRes, nonce, true)).not.toThrow();
    expect(verifyHeaders["set-cookie"]).toMatch(/^oidc_nonce=;/);
  });
});
