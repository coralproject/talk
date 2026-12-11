import Joi from "joi";
import { JSDOM } from "jsdom";
import nunjucks from "nunjucks";

import { AppOptions } from "coral-server/app";
import {
  canEmbedComment,
  getCommentEmbedCreatedAtFormatter,
  getCommentEmbedCSS,
  getCommentEmbedData,
  transform,
} from "coral-server/app/helpers/commentEmbedHelpers";
import { validate } from "coral-server/app/request/body";
import { constructTenantURL } from "coral-server/app/url";
import {
  Comment,
  retrieveComment,
  updateCommentEmbeddedAt,
} from "coral-server/models/comment";
import { retrieveStory } from "coral-server/models/story";
import { translate } from "coral-server/services/i18n";
import { RequestHandler, TenantCoralRequest } from "coral-server/types/express";

export type JSONPEmbedOptions = Pick<AppOptions, "mongo" | "config" | "i18n">;

export interface CommentEmbedJSONPData {
  ref: string;
  html: string;
  defaultFontsCSSURL: string;
  customFontsCSSURL?: string;
  commentID: string;
  staticRoot: string;
  includesIframe: boolean;
}

const CommentEmbedJSONPQuerySchema = Joi.object().keys({
  // Required for JSONP support.
  callback: Joi.string().allow("").optional(),
  commentID: Joi.string().required(),
  allowReplies: Joi.string().optional(),
  reactionLabel: Joi.string().optional(),
  customCSSURL: Joi.string().optional(),
  customFontsCSSURL: Joi.string().optional(),
  ref: Joi.string().required(),
});

interface CommentEmbedJSONPQuery {
  callback: string;
  commentID: string;
  ref: string;
  allowReplies?: string;
  reactionLabel?: string;
  customCSSURL?: string;
  customFontsCSSURL?: string;
}

/**
 * commentEmbedJSONPHandler returns html for a single comment embed using JSONP.
 */
export const commentEmbedJSONPHandler =
  ({
    mongo,
    config,
    i18n,
  }: JSONPEmbedOptions): RequestHandler<TenantCoralRequest> =>
  async (req, res, next) => {
    try {
      const { tenant } = req.coral;

      const bundle = i18n.getBundle(tenant.locale);
      const replyMessage = translate(
        bundle,
        "Reply",
        "comments-replyButton-reply"
      );
      const goToConversationMessage = translate(
        bundle,
        "Go to conversation",
        "comments-featured-gotoConversation"
      );

      const {
        commentID,
        ref,
        allowReplies,
        reactionLabel,
        customCSSURL: customCSSURLEmbed,
        customFontsCSSURL: customFontsCSSURLEmbed,
      }: CommentEmbedJSONPQuery = validate(
        CommentEmbedJSONPQuerySchema,
        req.query
      );

      let html = "";
      let includesIframe = false;
      let comment: Readonly<Comment> | null = null;
      if (commentID) {
        comment = await retrieveComment(mongo.comments(), tenant.id, commentID);

        // Unpublished comments (rejected, premod, withheld) must not be
        // rendered on these unauthenticated endpoints.
        if (!canEmbedComment(comment)) {
          res.sendStatus(404);
          return;
        }
      }

      const {
        customFontsCSSURL,
        customCSSURL,
        staticURI,
        streamCSS,
        defaultFontsCSS: { src: defaultFontsCSSURL },
      } = await getCommentEmbedCSS(tenant, { config });

      const tenantURL = constructTenantURL(config, tenant);

      const formatter = getCommentEmbedCreatedAtFormatter(tenant);

      if (comment) {
        const story = await retrieveStory(mongo, tenant.id, comment.storyID);
        const commentPermalinkURL = `${story?.url}?commentID=${commentID}`;

        const {
          commentAuthor,
          commentRevision,
          mediaUrl,
          giphyMedia,
          tenorMedia,
          klipyMedia,
          externalMediaUrl,
        } = await getCommentEmbedData(mongo, comment, tenant.id);

        includesIframe = !!mediaUrl || !!externalMediaUrl;

        // update the comment with an embeddedAt timestamp if not already set
        if (!comment.embeddedAt) {
          const now = new Date();
          void updateCommentEmbeddedAt(mongo, tenant.id, commentID, now);
        }

        const formattedCreatedAt = formatter.format(comment.createdAt);

        const includeReplies = allowReplies
          ? allowReplies === "true"
          : tenant.embeddedComments?.allowReplies;

        const sanitized = transform(
          // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
          new JSDOM("", {}).window as any,
          commentRevision.body
        );

        html = nunjucks.render("commentEmbed/singleCommentEmbed.html", {
          comment,
          commentAuthor,
          commentRevision,
          formattedCreatedAt,
          mediaUrl,
          includeReplies,
          streamCSS,
          customCSSURL: customCSSURLEmbed || customCSSURL,
          staticRoot: staticURI || tenantURL,
          giphyMedia,
          tenorMedia,
          klipyMedia,
          tenantURL,
          sanitized,
          replyMessage,
          goToConversationMessage,
          reactionLabel,
          commentPermalinkURL,
          commentID,
          externalMediaUrl,
        });
      }

      const data: CommentEmbedJSONPData = {
        ref,
        html,
        customFontsCSSURL: customFontsCSSURLEmbed || customFontsCSSURL,
        defaultFontsCSSURL,
        commentID,
        staticRoot: staticURI || tenantURL,
        includesIframe,
      };

      // Respond using jsonp.
      res.jsonp(data);
    } catch (err) {
      return next(err);
    }
  };
