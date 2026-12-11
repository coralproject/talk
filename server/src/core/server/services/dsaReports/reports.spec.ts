import { patchTextUtil } from "coral-server/test/textEncoder";
patchTextUtil();

jest.mock("coral-server/models/dsaReport/report", () => ({
  changeDSAReportStatus: jest.fn(),
  createDSAReport: jest.fn(),
  createDSAReportNote: jest.fn(),
  createDSAReportShare: jest.fn(),
  deleteDSAReportNote: jest.fn(),
  makeDSAReportDecision: jest.fn(),
  retrieveDSAReport: jest.fn(),
}));

jest.mock("coral-server/models/story", () => ({
  isStoryArchived: jest.fn().mockReturnValue(false),
  retrieveStory: jest.fn(),
}));

jest.mock("coral-server/stacks", () => ({
  rejectComment: jest.fn(),
}));

import { Config } from "coral-server/config";
import { ValidationError } from "coral-server/errors";
import { CoralEventPublisherBroker } from "coral-server/events/publisher";
import { GQLDSAReportDecisionLegality } from "coral-server/graph/schema/__generated__/types";
import { ExternalNotificationsQueue } from "coral-server/queue/tasks/externalNotifications";
import { makeDSAReportDecision } from "coral-server/services/dsaReports/reports";
import { ExternalNotificationsService } from "coral-server/services/notifications/externalService";
import { InternalNotificationContext } from "coral-server/services/notifications/internal/context";
import {
  createCommentFixture,
  createStoryFixture,
  createTenantFixture,
} from "coral-server/test/fixtures";
import {
  createMockDataCache,
  createMockI18n,
  createMockMongoContex,
  createMockRedis,
} from "coral-server/test/mocks";

/* eslint-disable-next-line */
const dsaReportModel = require("coral-server/models/dsaReport/report");
/* eslint-disable-next-line */
const storyModel = require("coral-server/models/story");
/* eslint-disable-next-line */
const stacks = require("coral-server/stacks");

const tenant = createTenantFixture();
const { ctx: mongo } = createMockMongoContex();
const redis = createMockRedis();
const cache = createMockDataCache();
const i18n = createMockI18n("translated");
const config = { get: jest.fn() } as unknown as Config;
const broker = {} as unknown as CoralEventPublisherBroker;
const externalNotifications = {} as unknown as ExternalNotificationsService;
const externalNotificationsQueue = {} as unknown as ExternalNotificationsQueue;

const createMockNotifications = () =>
  ({
    create: jest.fn(),
  } as unknown as InternalNotificationContext & { create: jest.Mock });

afterEach(jest.clearAllMocks);

describe("makeDSAReportDecision", () => {
  it("throws ValidationError before rejecting comment when reportID does not exist", async () => {
    const comment = createCommentFixture({ tenantID: tenant.id });
    const notifications = createMockNotifications();
    dsaReportModel.retrieveDSAReport.mockResolvedValue(null);

    await expect(
      makeDSAReportDecision(
        mongo,
        redis,
        cache,
        config,
        i18n,
        broker,
        notifications,
        externalNotifications,
        externalNotificationsQueue,
        tenant,
        comment,
        {
          commentID: comment.id,
          commentRevisionID: comment.revisions[0].id,
          userID: "mod-1",
          reportID: "missing-report",
          legality: GQLDSAReportDecisionLegality.ILLEGAL,
          legalGrounds: "grounds",
          detailedExplanation: "details",
        },
        undefined
      )
    ).rejects.toThrow(ValidationError);

    expect(stacks.rejectComment).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
    expect(dsaReportModel.makeDSAReportDecision).not.toHaveBeenCalled();
  });

  it("throws ValidationError before rejecting comment when report commentID does not match", async () => {
    const comment = createCommentFixture({ tenantID: tenant.id });
    const notifications = createMockNotifications();
    dsaReportModel.retrieveDSAReport.mockResolvedValue({
      id: "report-1",
      tenantID: tenant.id,
      commentID: "other-comment-id",
      userID: "reporter-1",
    });

    await expect(
      makeDSAReportDecision(
        mongo,
        redis,
        cache,
        config,
        i18n,
        broker,
        notifications,
        externalNotifications,
        externalNotificationsQueue,
        tenant,
        comment,
        {
          commentID: comment.id,
          commentRevisionID: comment.revisions[0].id,
          userID: "mod-1",
          reportID: "report-1",
          legality: GQLDSAReportDecisionLegality.ILLEGAL,
          legalGrounds: "grounds",
          detailedExplanation: "details",
        },
        undefined
      )
    ).rejects.toThrow(ValidationError);

    expect(stacks.rejectComment).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
    expect(dsaReportModel.makeDSAReportDecision).not.toHaveBeenCalled();
  });

  it("rejects comment and records decision when report exists and matches commentID", async () => {
    const story = createStoryFixture({ tenantID: tenant.id });
    const comment = createCommentFixture({
      tenantID: tenant.id,
      storyID: story.id,
    });
    const notifications = createMockNotifications();
    const report = {
      id: "report-1",
      tenantID: tenant.id,
      commentID: comment.id,
      userID: "reporter-1",
    };

    dsaReportModel.retrieveDSAReport.mockResolvedValue(report);
    storyModel.retrieveStory.mockResolvedValue(story);
    stacks.rejectComment.mockResolvedValue(comment);
    dsaReportModel.makeDSAReportDecision.mockResolvedValue({
      dsaReport: report,
    });

    const result = await makeDSAReportDecision(
      mongo,
      redis,
      cache,
      config,
      i18n,
      broker,
      notifications,
      externalNotifications,
      externalNotificationsQueue,
      tenant,
      comment,
      {
        commentID: comment.id,
        commentRevisionID: comment.revisions[0].id,
        userID: "mod-1",
        reportID: report.id,
        legality: GQLDSAReportDecisionLegality.ILLEGAL,
        legalGrounds: "grounds",
        detailedExplanation: "details",
      },
      undefined
    );

    expect(result).toEqual(report);
    expect(stacks.rejectComment).toHaveBeenCalledTimes(1);
    expect(notifications.create).toHaveBeenCalledTimes(2);
    expect(dsaReportModel.makeDSAReportDecision).toHaveBeenCalledTimes(1);
  });
});
