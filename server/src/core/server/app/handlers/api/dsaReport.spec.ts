import { patchTextUtil } from "coral-server/test/textEncoder";
patchTextUtil();

jest.mock("coral-server/models/dsaReport", () => ({
  retrieveDSAReport: jest.fn(),
}));

jest.mock("coral-server/services/dsaReports", () => ({
  sendReportDownload: jest.fn(),
}));

jest.mock("coral-server/app/request/limiter", () => ({
  RequestLimiter: jest.fn().mockImplementation(() => ({
    test: jest.fn().mockResolvedValue(undefined),
  })),
}));

import { Response } from "express";

import { reportDownloadHandler } from "coral-server/app/handlers/api/dsaReport";
import { Config } from "coral-server/config";
import { UserForbiddenError } from "coral-server/errors";
import { GQLUSER_ROLE } from "coral-server/graph/schema/__generated__/types";
import {
  createTenantFixture,
  createUserFixture,
} from "coral-server/test/fixtures";
import {
  createMockI18n,
  createMockMongoContex,
  createMockRedis,
} from "coral-server/test/mocks";
import { Request, TenantCoralRequest } from "coral-server/types/express";

/* eslint-disable-next-line */
const dsaReportModel = require("coral-server/models/dsaReport");
/* eslint-disable-next-line */
const dsaReportsService = require("coral-server/services/dsaReports");

const tenant = createTenantFixture();
const { ctx: mongo } = createMockMongoContex();
const redis = createMockRedis();
const i18n = createMockI18n("translated");
const config = { get: jest.fn() } as unknown as Config;

const commenter = createUserFixture({
  tenantID: tenant.id,
  role: GQLUSER_ROLE.COMMENTER,
});
const siteMod = createUserFixture({
  tenantID: tenant.id,
  role: GQLUSER_ROLE.MODERATOR,
  moderationScopes: {
    scoped: true,
    siteIDs: ["site-1"],
  },
});
const emptyScopedMod = createUserFixture({
  tenantID: tenant.id,
  role: GQLUSER_ROLE.MODERATOR,
  moderationScopes: {
    scoped: true,
    siteIDs: [],
  },
});
const orgMod = createUserFixture({
  tenantID: tenant.id,
  role: GQLUSER_ROLE.MODERATOR,
});
const admin = createUserFixture({
  tenantID: tenant.id,
  role: GQLUSER_ROLE.ADMIN,
});

const createRequest = (user?: typeof commenter) =>
  ({
    user,
    ip: "127.0.0.1",
    method: "GET",
    originalUrl: "/api/dsaReport/reportDownload?reportID=report-1",
    query: { reportID: "report-1" },
    coral: { tenant, now: new Date() },
  } as unknown as Request<TenantCoralRequest>);

const createResponse = () =>
  ({
    sendStatus: jest.fn(),
  } as unknown as Response & { sendStatus: jest.Mock });

afterEach(jest.clearAllMocks);

describe("reportDownloadHandler", () => {
  it.each([
    { label: "unauthenticated caller", user: undefined },
    { label: "commenter", user: commenter },
    { label: "site-scoped moderator", user: siteMod },
    { label: "empty-scoped moderator", user: emptyScopedMod },
  ])("rejects $label with UserForbiddenError", async ({ user }) => {
    const res = createResponse();
    const next = jest.fn();

    await reportDownloadHandler({ mongo, i18n, redis, config })(
      createRequest(user),
      res,
      next
    );

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(UserForbiddenError);
    expect(err.status).toBe(403);
    expect(dsaReportModel.retrieveDSAReport).not.toHaveBeenCalled();
    expect(dsaReportsService.sendReportDownload).not.toHaveBeenCalled();
  });

  it.each([
    { label: "organization moderator", user: orgMod },
    { label: "admin", user: admin },
  ])("allows $label to download DSA report", async ({ user }) => {
    const report = { id: "report-1", tenantID: tenant.id };
    dsaReportModel.retrieveDSAReport.mockResolvedValue(report);
    const res = createResponse();
    const next = jest.fn();

    await reportDownloadHandler({ mongo, i18n, redis, config })(
      createRequest(user),
      res,
      next
    );

    expect(next).not.toHaveBeenCalled();
    expect(dsaReportModel.retrieveDSAReport).toHaveBeenCalledWith(
      mongo,
      tenant.id,
      "report-1"
    );
    expect(dsaReportsService.sendReportDownload).toHaveBeenCalledTimes(1);
  });
});
