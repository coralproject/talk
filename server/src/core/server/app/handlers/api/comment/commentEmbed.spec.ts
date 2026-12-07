import { patchTextUtil } from "coral-server/test/textEncoder";
patchTextUtil();

jest.mock("coral-server/models/comment", () => {
  const actual = jest.requireActual("coral-server/models/comment");
  return {
    ...actual,
    retrieveComment: jest.fn(),
    updateCommentEmbeddedAt: jest.fn(),
  };
});

import { Response } from "express";

import { commentEmbedJSONPHandler } from "coral-server/app/handlers/api/comment/commentEmbed";
import { oembedProviderHandler } from "coral-server/app/handlers/api/oembedService";
import { GQLCOMMENT_STATUS } from "coral-server/graph/schema/__generated__/types";
import {
  createCommentFixture,
  createTenantFixture,
} from "coral-server/test/fixtures";
import { createMockI18n, createMockMongoContex } from "coral-server/test/mocks";
import { Request, TenantCoralRequest } from "coral-server/types/express";

/* eslint-disable-next-line */
const commentModel = require("coral-server/models/comment");

const { ctx: mongo } = createMockMongoContex();
const tenant = createTenantFixture();
const i18n = createMockI18n("translated");
const config = { get: jest.fn() } as any;

const unpublishedStatuses = [
  GQLCOMMENT_STATUS.REJECTED,
  GQLCOMMENT_STATUS.PREMOD,
  GQLCOMMENT_STATUS.SYSTEM_WITHHELD,
];

const createCommentEmbedRequest = (commentID: string) =>
  ({
    query: { commentID, ref: "ref-1", callback: "cb" },
    coral: { tenant },
  } as unknown as Request<TenantCoralRequest>);

const createOEmbedRequest = (commentID: string) =>
  ({
    query: {
      url: `https://news.example.com/story?commentID=${commentID}`,
    },
    coral: { tenant },
  } as unknown as Request<TenantCoralRequest>);

const createResponse = () =>
  ({
    sendStatus: jest.fn(),
    jsonp: jest.fn(),
    json: jest.fn(),
  } as unknown as Response & {
    sendStatus: jest.Mock;
    jsonp: jest.Mock;
    json: jest.Mock;
  });

afterEach(jest.resetAllMocks);

describe("unpublished comments are not served by public embed endpoints", () => {
  it.each(unpublishedStatuses)(
    "commentEmbed.js responds 404 for %s and does not stamp embeddedAt",
    async (status) => {
      const comment = createCommentFixture({
        tenantID: tenant.id,
        status,
      });
      commentModel.retrieveComment.mockResolvedValue(comment);

      const res = createResponse();
      const next = jest.fn();
      await Promise.resolve(
        commentEmbedJSONPHandler({ mongo, config, i18n })(
          createCommentEmbedRequest(comment.id),
          res,
          next
        )
      );

      expect(commentModel.retrieveComment).toHaveBeenCalledWith(
        expect.anything(),
        tenant.id,
        comment.id
      );
      expect(res.sendStatus).toHaveBeenCalledWith(404);
      expect(commentModel.updateCommentEmbeddedAt).not.toHaveBeenCalled();
      expect(res.jsonp).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    }
  );

  it.each(unpublishedStatuses)(
    "oEmbed responds 404 for %s and does not stamp embeddedAt",
    async (status) => {
      const comment = createCommentFixture({
        tenantID: tenant.id,
        status,
      });
      commentModel.retrieveComment.mockResolvedValue(comment);

      const res = createResponse();
      const next = jest.fn();
      await Promise.resolve(
        oembedProviderHandler({ mongo, config, i18n })(
          createOEmbedRequest(comment.id),
          res,
          next
        )
      );

      expect(res.sendStatus).toHaveBeenCalledWith(404);
      expect(commentModel.updateCommentEmbeddedAt).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    }
  );

  it("commentEmbed.js responds 404 when the comment does not exist", async () => {
    commentModel.retrieveComment.mockResolvedValue(null);

    const res = createResponse();
    const next = jest.fn();
    await Promise.resolve(
      commentEmbedJSONPHandler({ mongo, config, i18n })(
        createCommentEmbedRequest("missing-id"),
        res,
        next
      )
    );

    expect(res.sendStatus).toHaveBeenCalledWith(404);
    expect(commentModel.updateCommentEmbeddedAt).not.toHaveBeenCalled();
  });
});
