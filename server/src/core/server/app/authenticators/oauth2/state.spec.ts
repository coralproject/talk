import cookie from "cookie";
import express, { Request, Response } from "express";

import { REDIRECT_TO_PARAM } from "coral-common/common/lib/constants";

import { storeState, validateRedirectTo, verifyState } from "./state";

function createMockResponse() {
  return {
    cookie: jest.fn(),
    clearCookie: jest.fn(),
  } as unknown as Response & {
    cookie: jest.Mock;
    clearCookie: jest.Mock;
  };
}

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

describe("validateRedirectTo", () => {
  it.each([
    ["/admin", "/admin"],
    ["/admin/moderate", "/admin/moderate"],
    ["/embed/auth", "/embed/auth"],
    ["/embed/auth?foo=bar", "/embed/auth?foo=bar"],
    ["/admin/stories/../moderate", "/admin/moderate"],
  ])("accepts valid relative path %p", (input, expected) => {
    expect(validateRedirectTo(input)).toBe(expected);
  });

  it.each([
    "",
    null,
    undefined,
    123,
    ["/admin"],
    "//example.com",
    "///example.com",
    "/\\example.com",
    "\\\\example.com",
    "http:example.com",
    "https:example.com",
    "http:/example.com",
    "https://example.com",
    "https:\\\\example.com",
    "javascript:alert(1)",
    "data:text/html,test",
    "example.com",
    "/admin#section",
    "/admin\r\nHeader:value",
    "/admin\x00",
    "/admin\x7f",
    " /admin",
    " /\\example.com",
  ])("rejects invalid redirect value %p", (input) => {
    expect(() => validateRedirectTo(input)).toThrow(
      "invalid redirect parameter"
    );
  });
});

describe("storeState and verifyState", () => {
  it("stores normalized redirectTo with sameSite lax and verifies it", () => {
    const req = {
      query: { [REDIRECT_TO_PARAM]: "/embed/auth?tab=signin" },
    } as unknown as Request;
    const res = createMockResponse();

    const key = storeState(req, res, true);

    expect(key).not.toMatch(/[+/]/);
    expect(res.cookie).toHaveBeenCalledTimes(1);
    const [cookieName, cookieValue, cookieOptions] = res.cookie.mock
      .calls[0] as [string, string, Record<string, unknown>];
    expect(cookieName).toBe("oauth2_state");
    expect(cookieOptions).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
    });

    const parsedCookie = JSON.parse(cookieValue);
    expect(parsedCookie[key]).toEqual({ redirectTo: "/embed/auth?tab=signin" });

    const verifyReq = {
      headers: {
        cookie: cookie.serialize(cookieName, cookieValue),
      },
      query: { state: key },
    } as unknown as Request;
    const verifyRes = createMockResponse();

    const data = verifyState(verifyReq, verifyRes, true);
    expect(data).toEqual({ redirectTo: "/embed/auth?tab=signin" });
    expect(verifyRes.clearCookie).toHaveBeenCalledWith("oauth2_state", {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
    });
  });

  it("rejects invalid redirectTo in storeState", () => {
    const req = {
      query: { [REDIRECT_TO_PARAM]: "/\\example.com" },
    } as unknown as Request;
    const res = createMockResponse();

    expect(() => storeState(req, res, true)).toThrow(
      "invalid redirect parameter"
    );
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it("rejects tampered redirectTo in verifyState", () => {
    const stateValue = JSON.stringify({
      nonce123: { redirectTo: "http:example.com" },
    });
    const req = {
      headers: {
        cookie: cookie.serialize("oauth2_state", stateValue),
      },
      query: { state: "nonce123" },
    } as unknown as Request;
    const res = createMockResponse();

    expect(() => verifyState(req, res, false)).toThrow(
      "invalid redirect parameter"
    );
    expect(res.clearCookie).toHaveBeenCalledWith("oauth2_state", {
      httpOnly: true,
      secure: false,
      sameSite: "lax",
    });
  });
});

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
