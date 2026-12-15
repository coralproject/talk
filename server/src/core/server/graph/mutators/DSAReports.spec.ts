import { patchTextUtil } from "coral-server/test/textEncoder";
patchTextUtil();

jest.mock("coral-server/services/comments", () => {
  const actual = jest.requireActual("coral-server/services/comments");
  return {
    ...actual,
    createIllegalContent: jest.fn(),
  };
});

jest.mock("coral-server/services/dsaReports/reports", () => ({
  createDSAReport: jest.fn(),
  addDSAReportNote: jest.fn(),
  addDSAReportShare: jest.fn(),
  deleteDSAReportNote: jest.fn(),
  changeDSAReportStatus: jest.fn(),
  makeDSAReportDecision: jest.fn(),
}));

import fs from "fs";
import path from "path";

import {
  attachDirectiveResolvers,
  makeExecutableSchema,
} from "@graphql-tools/schema";
import { IResolvers } from "@graphql-tools/utils";
import { graphql } from "graphql";

import { UserForbiddenError } from "coral-server/errors";
import GraphContext from "coral-server/graph/context";
import auth from "coral-server/graph/directives/auth";
import { DSAReports } from "coral-server/graph/mutators/DSAReports";
import resolvers from "coral-server/graph/resolvers";
import {
  GQLDSAReportDecisionLegality,
  GQLDSAReportStatus,
  GQLUSER_ROLE,
} from "coral-server/graph/schema/__generated__/types";
import {
  createCommentFixture,
  createTenantFixture,
  createUserFixture,
} from "coral-server/test/fixtures";
import {
  createMockDataCache,
  createMockI18n,
  createMockMongoContex,
  createMockRedis,
} from "coral-server/test/mocks";

/* eslint-disable-next-line */
const dsaReportsService = require("coral-server/services/dsaReports/reports");
/* eslint-disable-next-line */
const commentsService = require("coral-server/services/comments");

const typeDefs = fs.readFileSync(
  path.join(__dirname, "../schema/schema.graphql"),
  "utf8"
);
const schema = attachDirectiveResolvers(
  makeExecutableSchema({
    typeDefs,
    resolvers: resolvers as IResolvers,
  }),
  { auth }
);
const tenant = createTenantFixture();
const { ctx: mongo } = createMockMongoContex();
const redis = createMockRedis();
const cache = createMockDataCache();
const i18n = createMockI18n("translated");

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

const createGraphContext = (user?: typeof commenter): GraphContext => {
  const dsaReport = {
    id: "report-1",
    referenceID: "ref-1",
    submissionID: "sub-1",
    createdAt: new Date(),
    lawBrokenDescription: "law",
    additionalInformation: "info",
    commentID: "comment-1",
    status: GQLDSAReportStatus.AWAITING_REVIEW,
    history: [],
  };

  return {
    user,
    tenant,
    mongo,
    redis,
    cache: {
      ...cache,
      commentActions: {},
    },
    config: { get: jest.fn() },
    i18n,
    broker: {},
    notifications: {},
    externalNotifications: {},
    externalNotificationsQueue: {},
    now: new Date(),
    req: undefined,
    loaders: {
      DSAReports: {
        connection: jest.fn().mockResolvedValue({
          edges: [],
          nodes: [],
          pageInfo: { hasNextPage: false, hasPreviousPage: false },
        }),
        dsaReport: {
          load: jest.fn().mockResolvedValue(dsaReport),
        },
      },
      Comments: {
        comment: {
          load: jest.fn().mockResolvedValue(
            createCommentFixture({
              id: "comment-1",
              tenantID: tenant.id,
            })
          ),
        },
      },
    },
    mutators: {
      DSAReports: {
        addDSAReportNote: jest.fn().mockResolvedValue(dsaReport),
        addDSAReportShare: jest.fn().mockResolvedValue(dsaReport),
        deleteDSAReportNote: jest.fn().mockResolvedValue(dsaReport),
        changeDSAReportStatus: jest.fn().mockResolvedValue(dsaReport),
        makeDSAReportDecision: jest.fn().mockResolvedValue(dsaReport),
      },
    },
  } as unknown as GraphContext;
};

afterEach(jest.clearAllMocks);

describe("DSA report GraphQL authorization", () => {
  const operations = [
    {
      name: "Query.dsaReports",
      source: `query { dsaReports { nodes { id } } }`,
    },
    {
      name: "Query.dsaReport",
      source: `query { dsaReport(id: "report-1") { id } }`,
    },
    {
      name: "Mutation.addDSAReportNote",
      source: `mutation { addDSAReportNote(input: { userID: "other", body: "note", reportID: "report-1", clientMutationId: "1" }) { dsaReport { id } } }`,
    },
    {
      name: "Mutation.addDSAReportShare",
      source: `mutation { addDSAReportShare(input: { userID: "other", reportID: "report-1", clientMutationId: "1" }) { dsaReport { id } } }`,
    },
    {
      name: "Mutation.deleteDSAReportNote",
      source: `mutation { deleteDSAReportNote(input: { id: "note-1", reportID: "report-1", clientMutationId: "1" }) { dsaReport { id } } }`,
    },
    {
      name: "Mutation.changeDSAReportStatus",
      source: `mutation { changeDSAReportStatus(input: { userID: "other", status: UNDER_REVIEW, reportID: "report-1", clientMutationId: "1" }) { dsaReport { id } } }`,
    },
    {
      name: "Mutation.makeDSAReportDecision",
      source: `mutation { makeDSAReportDecision(input: { userID: "other", legality: LEGAL, reportID: "report-1", commentID: "comment-1", commentRevisionID: "rev-1", clientMutationId: "1" }) { dsaReport { id } } }`,
    },
  ];

  const unauthorizedUsers = [
    { label: "unauthenticated caller", user: undefined },
    { label: "commenter", user: commenter },
    { label: "site-scoped moderator", user: siteMod },
    { label: "empty-scoped moderator", user: emptyScopedMod },
  ];

  const authorizedUsers = [
    { label: "organization moderator", user: orgMod },
    { label: "admin", user: admin },
  ];

  for (const op of operations) {
    it.each(unauthorizedUsers)(
      "rejects $label on " + op.name,
      async ({ user }) => {
        const ctx = createGraphContext(user);
        const result = await graphql({
          schema,
          source: op.source,
          contextValue: ctx,
        });

        expect(result.errors).toHaveLength(1);
        expect(result.errors![0].originalError).toBeInstanceOf(
          UserForbiddenError
        );
      }
    );

    it.each(authorizedUsers)(
      "allows $label on " + op.name,
      async ({ user }) => {
        const ctx = createGraphContext(user);
        const result = await graphql({
          schema,
          source: op.source,
          contextValue: ctx,
        });

        expect(result.errors).toBeUndefined();
      }
    );
  }
});

describe("DSAReports mutator actor attribution", () => {
  it("uses ctx.user.id instead of caller-supplied userID for authenticated mutations", async () => {
    const ctx = createGraphContext(orgMod);
    const mutator = DSAReports(ctx);

    await mutator.addDSAReportNote({
      userID: "spoofed-user-id",
      body: "note body",
      reportID: "report-1",
      clientMutationId: "1",
    });
    expect(dsaReportsService.addDSAReportNote).toHaveBeenCalledWith(
      ctx.mongo,
      ctx.tenant,
      {
        userID: orgMod.id,
        body: "note body",
        reportID: "report-1",
      }
    );

    await mutator.addDSAReportShare({
      userID: "spoofed-user-id",
      reportID: "report-1",
      clientMutationId: "2",
    });
    expect(dsaReportsService.addDSAReportShare).toHaveBeenCalledWith(
      ctx.mongo,
      ctx.tenant,
      {
        userID: orgMod.id,
        reportID: "report-1",
      }
    );

    await mutator.changeDSAReportStatus({
      userID: "spoofed-user-id",
      status: GQLDSAReportStatus.UNDER_REVIEW,
      reportID: "report-1",
      clientMutationId: "3",
    });
    expect(dsaReportsService.changeDSAReportStatus).toHaveBeenCalledWith(
      ctx.mongo,
      ctx.tenant,
      {
        userID: orgMod.id,
        status: GQLDSAReportStatus.UNDER_REVIEW,
        reportID: "report-1",
      }
    );

    await mutator.makeDSAReportDecision({
      userID: "spoofed-user-id",
      legality: GQLDSAReportDecisionLegality.LEGAL,
      reportID: "report-1",
      commentID: "comment-1",
      commentRevisionID: "rev-1",
      clientMutationId: "4",
    });
    expect(dsaReportsService.makeDSAReportDecision).toHaveBeenCalledWith(
      ctx.mongo,
      ctx.redis,
      ctx.cache,
      ctx.config,
      ctx.i18n,
      ctx.broker,
      ctx.notifications,
      ctx.externalNotifications,
      ctx.externalNotificationsQueue,
      ctx.tenant,
      expect.anything(),
      {
        userID: orgMod.id,
        legality: GQLDSAReportDecisionLegality.LEGAL,
        legalGrounds: undefined,
        detailedExplanation: undefined,
        reportID: "report-1",
        commentID: "comment-1",
        commentRevisionID: "rev-1",
      },
      ctx.req
    );
  });

  it("uses ctx.user.id for authenticated createDSAReport and ignores caller userID", async () => {
    dsaReportsService.createDSAReport.mockResolvedValue({ id: "report-1" });
    const ctx = createGraphContext(commenter);
    const mutator = DSAReports(ctx);

    await mutator.createDSAReport({
      commentID: "comment-1",
      userID: "spoofed-user-id",
      lawBrokenDescription: "law",
      additionalInformation: "info",
      clientMutationId: "1",
    });

    expect(dsaReportsService.createDSAReport).toHaveBeenCalledWith(
      ctx.mongo,
      ctx.tenant,
      {
        commentID: "comment-1",
        userID: commenter.id,
        lawBrokenDescription: "law",
        additionalInformation: "info",
        submissionID: undefined,
      }
    );
    expect(commentsService.createIllegalContent).toHaveBeenCalledTimes(1);
  });

  it("uses null for anonymous createDSAReport even when caller supplies userID", async () => {
    dsaReportsService.createDSAReport.mockResolvedValue({ id: "report-1" });
    const ctx = createGraphContext(undefined);
    const mutator = DSAReports(ctx);

    await mutator.createDSAReport({
      commentID: "comment-1",
      userID: "spoofed-user-id",
      lawBrokenDescription: "law",
      additionalInformation: "info",
      clientMutationId: "1",
    });

    expect(dsaReportsService.createDSAReport).toHaveBeenCalledWith(
      ctx.mongo,
      ctx.tenant,
      {
        commentID: "comment-1",
        userID: null,
        lawBrokenDescription: "law",
        additionalInformation: "info",
        submissionID: undefined,
      }
    );
  });
});
