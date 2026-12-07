import { patchTextUtil } from "coral-server/test/textEncoder";
patchTextUtil();

jest.mock("coral-server/models/site");

import { resolveAuthOpenerOrigin } from "coral-server/app/helpers/resolveAuthOpenerOrigin";
import { Config } from "coral-server/config";
import {
  createSiteFixture,
  createTenantFixture,
} from "coral-server/test/fixtures";
import { createMockMongoContex } from "coral-server/test/mocks";
import { Request } from "coral-server/types/express";

/* eslint-disable-next-line */
const siteModel = require("coral-server/models/site");

const { ctx: mongo } = createMockMongoContex();
const tenant = createTenantFixture({ domain: "coral.example.com" });
const publisher = "https://news.example.com";

const config = {
  get: (key: string) => {
    if (key === "env") {
      return "production";
    }
    if (key === "dev_port") {
      return 8080;
    }
    return undefined;
  },
} as unknown as Config;

const createRequest = ({
  origin,
  referer,
  host = "coral.example.com",
  protocol = "https",
}: {
  origin?: string | string[];
  referer?: string;
  host?: string;
  protocol?: string;
} = {}) =>
  ({
    query: origin !== undefined ? { origin } : {},
    protocol,
    get: (name: string) => (name.toLowerCase() === "host" ? host : undefined),
    headers: referer ? { referer } : {},
    coral: { tenant },
  } as unknown as Request);

afterEach(jest.resetAllMocks);

describe("resolveAuthOpenerOrigin", () => {
  it("accepts an exact site allowed origin from the query", async () => {
    siteModel.retrieveSiteByOrigin.mockResolvedValue(
      createSiteFixture({
        tenantID: tenant.id,
        allowedOrigins: [publisher],
      })
    );

    await expect(
      resolveAuthOpenerOrigin(
        createRequest({ origin: publisher }),
        mongo,
        config
      )
    ).resolves.toBe(publisher);
    expect(siteModel.retrieveSiteByOrigin).toHaveBeenCalledWith(
      mongo,
      tenant.id,
      publisher
    );
  });

  it("accepts the Coral tenant origin so AMP popups still work", async () => {
    siteModel.retrieveSiteByOrigin.mockResolvedValue(null);

    await expect(
      resolveAuthOpenerOrigin(
        createRequest({ origin: "https://coral.example.com" }),
        mongo,
        config
      )
    ).resolves.toBe("https://coral.example.com");
    expect(siteModel.retrieveSiteByOrigin).not.toHaveBeenCalled();
  });

  it("falls back to the Referer origin when the query is missing", async () => {
    siteModel.retrieveSiteByOrigin.mockResolvedValue(
      createSiteFixture({ tenantID: tenant.id, allowedOrigins: [publisher] })
    );

    await expect(
      resolveAuthOpenerOrigin(
        createRequest({ referer: `${publisher}/story/1` }),
        mongo,
        config
      )
    ).resolves.toBe(publisher);
  });

  it("rejects an origin that is not on the tenant allowlist", async () => {
    siteModel.retrieveSiteByOrigin.mockResolvedValue(null);

    await expect(
      resolveAuthOpenerOrigin(
        createRequest({ origin: "https://attacker.example" }),
        mongo,
        config
      )
    ).resolves.toBeUndefined();
  });

  it("rejects look-alike hosts and userinfo tricks", async () => {
    siteModel.retrieveSiteByOrigin.mockResolvedValue(null);

    await expect(
      resolveAuthOpenerOrigin(
        createRequest({ origin: "https://news.example.com.evil.com" }),
        mongo,
        config
      )
    ).resolves.toBeUndefined();
    await expect(
      resolveAuthOpenerOrigin(
        createRequest({ origin: "https://news.example.com@evil.com" }),
        mongo,
        config
      )
    ).resolves.toBeUndefined();
    expect(siteModel.retrieveSiteByOrigin).toHaveBeenCalledWith(
      mongo,
      tenant.id,
      "https://evil.com"
    );
  });

  it("rejects missing, malformed, and non-http origins", async () => {
    await expect(
      resolveAuthOpenerOrigin(createRequest({}), mongo, config)
    ).resolves.toBeUndefined();
    await expect(
      resolveAuthOpenerOrigin(
        createRequest({ origin: "not a url" }),
        mongo,
        config
      )
    ).resolves.toBeUndefined();
    await expect(
      resolveAuthOpenerOrigin(
        createRequest({ origin: "javascript:alert(1)" }),
        mongo,
        config
      )
    ).resolves.toBeUndefined();
    expect(siteModel.retrieveSiteByOrigin).not.toHaveBeenCalled();
  });

  it("rejects a repeated origin query parameter", async () => {
    await expect(
      resolveAuthOpenerOrigin(
        createRequest({ origin: [publisher, publisher] }),
        mongo,
        config
      )
    ).resolves.toBeUndefined();
    expect(siteModel.retrieveSiteByOrigin).not.toHaveBeenCalled();
  });
});
