import { patchTextUtil } from "coral-server/test/textEncoder";
patchTextUtil();

import { canEmbedComment } from "coral-server/app/helpers/commentEmbedHelpers";
import { GQLCOMMENT_STATUS } from "coral-server/graph/schema/__generated__/types";
import { createCommentFixture } from "coral-server/test/fixtures";

describe("canEmbedComment", () => {
  it.each([GQLCOMMENT_STATUS.NONE, GQLCOMMENT_STATUS.APPROVED])(
    "allows published status %s",
    (status) => {
      expect(canEmbedComment(createCommentFixture({ status }))).toBe(true);
    }
  );

  it.each([
    GQLCOMMENT_STATUS.REJECTED,
    GQLCOMMENT_STATUS.PREMOD,
    GQLCOMMENT_STATUS.SYSTEM_WITHHELD,
  ])("rejects unpublished status %s", (status) => {
    expect(canEmbedComment(createCommentFixture({ status }))).toBe(false);
  });

  it("rejects a missing comment", () => {
    expect(canEmbedComment(null)).toBe(false);
    expect(canEmbedComment(undefined)).toBe(false);
  });

  it("rejects a published comment with no revisions to render", () => {
    const comment = createCommentFixture({
      status: GQLCOMMENT_STATUS.APPROVED,
    });
    comment.revisions = [];
    expect(canEmbedComment(comment)).toBe(false);
  });
});
