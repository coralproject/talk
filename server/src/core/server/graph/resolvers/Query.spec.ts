import {
  attachDirectiveResolvers,
  makeExecutableSchema,
} from "@graphql-tools/schema";
import fs from "fs";
import { graphql, GraphQLResolveInfo } from "graphql";
import path from "path";

import { UserForbiddenError } from "coral-server/errors";
import GraphContext from "coral-server/graph/context";
import auth from "coral-server/graph/directives/auth";
import { markLastSeenNotification } from "coral-server/models/notifications/notification";

import { GQLUSER_ROLE } from "coral-server/graph/schema/__generated__/types";

import { Query } from "./Query";

jest.mock("coral-server/models/notifications/notification", () => ({
  markLastSeenNotification: jest.fn(),
}));

const mockedMarkLastSeenNotification =
  markLastSeenNotification as jest.MockedFunction<
    typeof markLastSeenNotification
  >;

const schemaSDL = fs.readFileSync(
  path.join(__dirname, "../schema/schema.graphql"),
  "utf8"
);

function buildTestSchema() {
  const schema = makeExecutableSchema({
    typeDefs: schemaSDL,
    resolvers: {
      Query: {
        notifications: Query.notifications,
      },
    },
    resolverValidationOptions: {
      requireResolversForResolveType: false,
    },
  });

  return attachDirectiveResolvers(schema, { auth });
}

const NOTIFICATIONS_QUERY = `
  query Notifications($ownerID: ID!) {
    notifications(ownerID: $ownerID) {
      edges {
        node {
          id
        }
      }
      pageInfo {
        hasNextPage
      }
    }
  }
`;

function createUserFixture(overrides: Record<string, any> = {}) {
  return {
    id: "user-1",
    tenantID: "tenant-1",
    username: "user1",
    email: "user1@example.com",
    role: GQLUSER_ROLE.COMMENTER,
    status: {
      ban: { active: false, history: [] },
      suspension: { history: [] },
      warning: { active: false, history: [] },
      premod: { active: false, history: [] },
      username: { history: [] },
    },
    ...overrides,
  };
}

function createGraphContext(user: any = null) {
  const userLoad = jest.fn().mockResolvedValue(user);
  const notificationsConnection = jest.fn().mockResolvedValue({
    edges: [],
    nodes: [{ id: "notif-1", createdAt: new Date("2026-01-01T00:00:00Z") }],
    pageInfo: { hasNextPage: false, hasPreviousPage: false },
  });
  const clearCountForUser = jest.fn().mockResolvedValue(undefined);

  const ctx = {
    user,
    tenant: { id: "tenant-1" },
    mongo: {},
    loaders: {
      Users: {
        user: { load: userLoad },
      },
      Notifications: {
        connection: notificationsConnection,
      },
    },
    notifications: {
      clearCountForUser,
    },
  } as unknown as GraphContext;

  return {
    ctx,
    userLoad,
    notificationsConnection,
    clearCountForUser,
  };
}

describe("Query.notifications", () => {
  const schema = buildTestSchema();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects unauthenticated requests without side effects", async () => {
    const { ctx, userLoad, notificationsConnection, clearCountForUser } =
      createGraphContext(null);

    await expect(
      Query.notifications(
        undefined,
        { ownerID: "user-1", first: 10 },
        ctx,
        {} as unknown as GraphQLResolveInfo
      )
    ).rejects.toThrow(UserForbiddenError);

    const result = await graphql(schema, NOTIFICATIONS_QUERY, undefined, ctx, {
      ownerID: "user-1",
    });

    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0].originalError).toBeInstanceOf(UserForbiddenError);
    expect(userLoad).not.toHaveBeenCalled();
    expect(notificationsConnection).not.toHaveBeenCalled();
    expect(mockedMarkLastSeenNotification).not.toHaveBeenCalled();
    expect(clearCountForUser).not.toHaveBeenCalled();
  });

  it.each([GQLUSER_ROLE.COMMENTER, GQLUSER_ROLE.MODERATOR, GQLUSER_ROLE.ADMIN])(
    "rejects authenticated cross-user access for role %s without side effects",
    async (role) => {
      const caller = createUserFixture({ id: "caller-id", role });
      const { ctx, userLoad, notificationsConnection, clearCountForUser } =
        createGraphContext(caller);

      const result = await graphql(
        schema,
        NOTIFICATIONS_QUERY,
        undefined,
        ctx,
        {
          ownerID: "target-user-id",
        }
      );

      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0].originalError).toBeInstanceOf(
        UserForbiddenError
      );
      expect(userLoad).not.toHaveBeenCalled();
      expect(notificationsConnection).not.toHaveBeenCalled();
      expect(mockedMarkLastSeenNotification).not.toHaveBeenCalled();
      expect(clearCountForUser).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["active", {}],
    [
      "BANNED",
      {
        status: {
          ban: { active: true, history: [] },
          suspension: { history: [] },
          warning: { active: false, history: [] },
          premod: { active: false, history: [] },
          username: { history: [] },
        },
      },
    ],
    [
      "SUSPENDED",
      {
        status: {
          ban: { active: false, history: [] },
          suspension: {
            history: [
              {
                from: {
                  start: new Date(Date.now() - 60_000),
                  finish: new Date(Date.now() + 60_000),
                },
              },
            ],
          },
          warning: { active: false, history: [] },
          premod: { active: false, history: [] },
          username: { history: [] },
        },
      },
    ],
    [
      "WARNED",
      {
        status: {
          ban: { active: false, history: [] },
          suspension: { history: [] },
          warning: { active: true, history: [{ active: true }] },
          premod: { active: false, history: [] },
          username: { history: [] },
        },
      },
    ],
    [
      "PENDING_DELETION",
      {
        scheduledDeletionDate: new Date(Date.now() + 86_400_000),
      },
    ],
  ])("allows own-user access for %s user", async (_label, overrides) => {
    const user = createUserFixture({ id: "user-1", ...overrides });
    const { ctx, userLoad, notificationsConnection, clearCountForUser } =
      createGraphContext(user);

    const result = await graphql(schema, NOTIFICATIONS_QUERY, undefined, ctx, {
      ownerID: "user-1",
    });

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      notifications: {
        edges: [],
        pageInfo: { hasNextPage: false },
      },
    });
    expect(userLoad).toHaveBeenCalledWith("user-1");
    expect(notificationsConnection).toHaveBeenCalledWith({
      ownerID: "user-1",
      first: 10,
      after: undefined,
    });
    expect(mockedMarkLastSeenNotification).toHaveBeenCalledTimes(1);
    expect(clearCountForUser).toHaveBeenCalledWith("tenant-1", "user-1");
  });
});
