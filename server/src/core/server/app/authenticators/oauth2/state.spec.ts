import express, { Request, Response } from "express";

import { REDIRECT_TO_PARAM } from "coral-common/common/lib/constants";

import { storeState, verifyState } from "./state";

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

describe("oauth2 state cookie", () => {
  it("uses a cookie name accepted by express/cookie serialization and round-trips", () => {
    const storeReq = {
      query: { [REDIRECT_TO_PARAM]: "/admin" },
    } as unknown as Request;
    const { res: storeRes, headers: storeHeaders } = createExpressResponse();

    const key = storeState(storeReq, storeRes, true);
    const setCookie = storeHeaders["set-cookie"];
    expect(typeof setCookie).toBe("string");
    expect(setCookie).toMatch(/^oauth2_state=/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");

    const cookiePair = (setCookie as string).split(";")[0];
    const verifyReq = {
      headers: { cookie: cookiePair },
      query: { state: key },
    } as unknown as Request;
    const { res: verifyRes, headers: verifyHeaders } = createExpressResponse();

    const data = verifyState(verifyReq, verifyRes, true);
    expect(data).toEqual({ redirectTo: "/admin" });
    expect(verifyHeaders["set-cookie"]).toMatch(/^oauth2_state=;/);
  });
});
