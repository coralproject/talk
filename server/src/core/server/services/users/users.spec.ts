import { patchTextUtil } from "coral-server/test/textEncoder";
patchTextUtil();

import { pureMerge } from "coral-common/common/lib/utils";
jest.mock("coral-server/models/user");
jest.mock("coral-server/models/site");

import {
  ModeratorCannotBeBannedOnSiteError,
  UserForbiddenError,
  ValidationError,
} from "coral-server/errors";
import {
  createSiteFixture,
  createTenantFixture,
  createUserFixture,
} from "coral-server/test/fixtures";
import {
  createMockDataCache,
  createMockMailer,
  createMockMongoContex,
  createMockRejector,
} from "coral-server/test/mocks";

import {
  ban,
  premod,
  removePremod,
  removeSuspension,
  removeWarning,
  sendModMessage,
  suspend,
  updateMembershipScopes,
  updateRole,
  updateUserBan,
  warn,
} from "./users";

import { GQLUSER_ROLE } from "coral-server/graph/schema/__generated__/types";
import { demoteMember, promoteMember } from ".";

describe("updateUserBan", () => {
  afterEach(jest.clearAllMocks);

  const cache = createMockDataCache();
  const mailer = createMockMailer();
  const rejector = createMockRejector();
  const { ctx: mongo } = createMockMongoContex();
  const tenant = createTenantFixture();
  const tenantID = tenant.id;
  const badUser = createUserFixture();
  const siteA = createSiteFixture({ tenantID: tenant.id });
  const siteB = createSiteFixture({ tenantID: tenant.id });
  const admin = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.ADMIN,
  });

  /* eslint-disable-next-line */
  const userService = require("coral-server/models/user");

  it("rejects updates by non mod users", async () => {
    const commenter = createUserFixture({
      tenantID: tenant.id,
      role: GQLUSER_ROLE.COMMENTER,
    });
    await expect(
      async () =>
        await updateUserBan(
          mongo,
          cache,
          mailer,
          rejector,
          tenant,
          commenter,
          badUser.id,
          "Test message",
          false,
          [siteA.id]
        )
    ).rejects.toThrow(UserForbiddenError);

    const staff = createUserFixture({
      tenantID: tenant.id,
      role: GQLUSER_ROLE.STAFF,
    });

    await expect(
      async () =>
        await updateUserBan(
          mongo,
          cache,
          mailer,
          rejector,
          tenant,
          staff,
          badUser.id,
          "Test message",
          false,
          [siteA.id]
        )
    ).rejects.toThrow(UserForbiddenError);
  });

  it("rejects updates out of mods scope", async () => {
    const siteAMod = createUserFixture({
      tenantID: tenant.id,
      moderationScopes: {
        siteIDs: [siteA.id],
        scoped: true,
      },
    });

    await expect(
      async () =>
        await updateUserBan(
          mongo,
          cache,
          mailer,
          rejector,
          tenant,
          siteAMod,
          badUser.id,
          "Test message",
          false,
          [siteB.id]
        )
    ).rejects.toThrow(UserForbiddenError);
  });

  it("rejects if banIds and unbanIds are overlapping", async () => {
    const orgMod = createUserFixture({
      tenantID: tenant.id,
      role: GQLUSER_ROLE.MODERATOR,
    });

    await expect(
      async () =>
        await updateUserBan(
          mongo,
          cache,
          mailer,
          rejector,
          tenant,
          orgMod,
          badUser.id,
          "Test message",
          false,
          [siteA.id, siteB.id],
          [siteA.id]
        )
    ).rejects.toThrow(ValidationError);
  });

  it("skips already banned sites", async () => {
    const bannedOnSiteA = createUserFixture({
      tenantID: tenant.id,
      status: {
        ban: {
          siteIDs: [siteA.id],
        },
      },
    });

    /* eslint-disable-next-line */
    require("coral-server/models/user").retrieveUser.mockResolvedValue(
      bannedOnSiteA
    );

    const res = await updateUserBan(
      mongo,
      cache,
      mailer,
      rejector,
      tenant,
      admin,
      bannedOnSiteA.id,
      "Test message",
      false,
      [siteA.id]
    );

    expect(res.id).toEqual(bannedOnSiteA.id);
    expect(
      /* eslint-disable-next-line */
      userService.siteBanUser
    ).toHaveBeenCalledTimes(0);
    expect(mailer.add).toHaveBeenCalledTimes(0);
  });

  it("performs bans on new sites", async () => {
    const bannedOnSiteB = createUserFixture({
      tenantID,
      status: {
        ban: {
          siteIDs: [siteB.id],
        },
      },
    });

    userService.retrieveUser.mockResolvedValue(bannedOnSiteB);
    userService.siteBanUser.mockResolvedValue(bannedOnSiteB);

    const res = await updateUserBan(
      mongo,
      cache,
      mailer,
      rejector,
      tenant,
      admin,
      bannedOnSiteB.id,
      "TEST MESSAGE",
      true,
      [siteA.id]
    );

    expect(res.id).toEqual(bannedOnSiteB.id);
    expect(userService.siteBanUser).toHaveBeenCalledTimes(1);
    expect(mailer.add).toHaveBeenCalledTimes(1);
    expect(rejector.add).toHaveBeenCalledTimes(1);
  });

  it("skips currently unbanned sites", async () => {
    const notBannedUser = createUserFixture({
      tenantID,
    });

    userService.retrieveUser.mockResolvedValue(notBannedUser);

    const res = await updateUserBan(
      mongo,
      cache,
      mailer,
      rejector,
      tenant,
      admin,
      notBannedUser.id,
      "TEST MESSAGE",
      false,
      [],
      [siteA.id, siteB.id]
    );

    expect(res.id).toEqual(notBannedUser.id);
    expect(userService.removeUserSiteBan).toHaveBeenCalledTimes(0);
  });

  it("observes rejectExistingComments argument", async () => {
    const unbannedUser = createUserFixture({
      tenantID,
    });

    userService.retrieveUser.mockResolvedValue(unbannedUser);
    userService.siteBanUser.mockResolvedValue(unbannedUser);

    const dontRejectRes = await updateUserBan(
      mongo,
      cache,
      mailer,
      rejector,
      tenant,
      admin,
      unbannedUser.id,
      "Test Message",
      false,
      [siteA.id, siteB.id]
    );

    expect(dontRejectRes.id).toEqual(unbannedUser.id);
    expect(rejector.add).toHaveBeenCalledTimes(0);

    const rejectRes = await updateUserBan(
      mongo,
      cache,
      mailer,
      rejector,
      tenant,
      admin,
      unbannedUser.id,
      "Test Message",
      true,
      [siteA.id, siteB.id]
    );

    expect(rejectRes.id).toEqual(unbannedUser.id);
    expect(rejector.add).toHaveBeenCalledTimes(1);
  });

  it("rejects updates from a scoped moderator with empty siteIDs", async () => {
    const emptyScopedMod = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.MODERATOR,
      moderationScopes: {
        scoped: true,
        siteIDs: [],
      },
    });

    await expect(
      updateUserBan(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        emptyScopedMod,
        badUser.id,
        "Test message",
        false,
        [siteA.id]
      )
    ).rejects.toThrow(UserForbiddenError);

    await expect(
      updateUserBan(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        emptyScopedMod,
        badUser.id,
        "Test message",
        false,
        [],
        [siteA.id]
      )
    ).rejects.toThrow(UserForbiddenError);
  });

  it("rejects targeting an admin, self, or site-banning an org moderator", async () => {
    const orgMod = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.MODERATOR,
      moderationScopes: { scoped: false },
    });
    const otherAdmin = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.ADMIN,
    });

    userService.retrieveUser.mockResolvedValueOnce(otherAdmin);
    await expect(
      updateUserBan(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        orgMod,
        otherAdmin.id,
        "Test message",
        false,
        [siteA.id]
      )
    ).rejects.toThrow(UserForbiddenError);

    userService.retrieveUser.mockResolvedValueOnce(orgMod);
    await expect(
      updateUserBan(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        orgMod,
        orgMod.id,
        "Test message",
        false,
        [siteA.id]
      )
    ).rejects.toThrow(UserForbiddenError);

    const otherOrgMod = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.MODERATOR,
      moderationScopes: { scoped: false },
    });
    userService.retrieveUser.mockResolvedValueOnce(otherOrgMod);
    await expect(
      updateUserBan(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        admin,
        otherOrgMod.id,
        "Test message",
        false,
        [siteA.id]
      )
    ).rejects.toThrow(ModeratorCannotBeBannedOnSiteError);
  });
});

describe("updateRole", () => {
  afterEach(jest.clearAllMocks);

  const { ctx: mongo } = createMockMongoContex();
  const tenant = createTenantFixture();
  const tenantID = tenant.id;

  const commenterA = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.COMMENTER,
  });

  it("doesn't allow users to update their own roles", async () => {
    await expect(async () => {
      await updateRole(
        mongo,
        tenant,
        commenterA,
        commenterA.id,
        GQLUSER_ROLE.MODERATOR,
        false
      );
    }).rejects.toThrow(Error);
  });
});

describe("promote/demoteMember", () => {
  afterEach(jest.clearAllMocks);

  const { ctx: mongo } = createMockMongoContex();
  const tenant = createTenantFixture();
  const tenantID = tenant.id;
  const siteA = createSiteFixture({ tenantID });
  const siteB = createSiteFixture({ tenantID });
  const siteC = createSiteFixture({ tenantID });

  const siteABMod = createUserFixture({
    role: GQLUSER_ROLE.MODERATOR,
    moderationScopes: {
      siteIDs: [siteA.id, siteB.id],
      scoped: true,
    },
  });
  const siteCMod = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MODERATOR,
    moderationScopes: {
      siteIDs: [siteC.id],
      scoped: true,
    },
  });
  const member = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MEMBER,
  });
  const promotedMember = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MEMBER,
    membershipScopes: { siteIDs: [siteA.id, siteB.id], scoped: true },
  });
  const siteAMember = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MEMBER,
    membershipScopes: { siteIDs: [siteA.id], scoped: true },
  });

  const users = [siteABMod, siteCMod, member, promotedMember, siteAMember];

  beforeEach(() => {
    /* eslint-disable-next-line */
    require("coral-server/models/user").retrieveUser.mockImplementation(
      (_mongo: any, _tenantID: any, userID: string) =>
        Promise.resolve(users.find((u) => u.id === userID) ?? null)
    );
  });

  /* eslint-disable-next-line */
  require("coral-server/models/user").pullUserMembershipScopes.mockImplementation(
    (_mongo: any, _tenantID: any, userID: any, scopes: string[]) => {
      const user = users.find((u) => u.id === userID);

      return {
        ...user,
        membershipScopes: {
          siteIDs: user!.membershipScopes!.siteIDs!.filter(
            (id) => !scopes.includes(id)
          ),
        },
      };
    }
  );

  /* eslint-disable-next-line */
  require("coral-server/models/user").updateUserRole.mockImplementation(
    (_mongo: any, _tenantID: any, userID: string, role: GQLUSER_ROLE) => {
      const user = users.find((u) => u.id === userID);

      return {
        ...user,
        role,
      };
    }
  );

  /* eslint-disable-next-line */
  require("coral-server/models/user").pullUserMembershipScopes.mockImplementation(
    (_mongo: any, _tenantID: any, userID: string, scopes: string[]) => {
      const user = users.find((u) => u.id === userID);
      return {
        ...user,
        membershipScopes: {
          siteIDs: user!.membershipScopes!.siteIDs!.filter(
            (id) => !scopes.includes(id)
          ),
        },
      };
    }
  );

  it("allows site mods to grant member privileges in their scope", async () => {
    /* eslint-disable-next-line */
    require("coral-server/models/user").mergeUserMembershipScopes.mockImplementation(
      (_mongo: any, _tenantID: any, userID: string, scopes: string[]) => {
        const user = users.find((u) => u.id === userID);

        return pureMerge(user, {
          membershipScopes: { siteIDs: scopes },
        });
      }
    );

    for (const siteID of siteABMod.moderationScopes!.siteIDs!) {
      const res = await promoteMember(mongo, tenant, siteABMod, member.id, [
        siteID,
      ]);

      expect(res.membershipScopes!.siteIDs!.includes(siteID)).toBeTruthy();
    }
  });

  it("allows site mods to revoke membership privileges within their scope", async () => {
    for (const siteID of siteABMod.moderationScopes!.siteIDs!) {
      const res = await demoteMember(
        mongo,
        tenant,
        siteABMod,
        promotedMember.id,
        [siteID]
      );

      expect(res.membershipScopes?.siteIDs).not.toContain(siteID);
    }
  });

  it("revokes memnber role if no scopes left", async () => {
    const res = await demoteMember(mongo, tenant, siteABMod, siteAMember.id, [
      siteA.id,
    ]);

    expect(res.role).toEqual(GQLUSER_ROLE.COMMENTER);
  });

  it("doesnt allow site mods to promote/demote users to/from sites out of their scope", async () => {
    await expect(async () => {
      void (await promoteMember(mongo, tenant, siteABMod, siteAMember.id, [
        siteC.id,
      ]));
    }).rejects.toThrow(UserForbiddenError);

    await expect(async () => {
      await demoteMember(mongo, tenant, siteCMod, promotedMember.id, [
        siteA.id,
      ]);
    }).rejects.toThrow(UserForbiddenError);
  });

  it("rejects demoteMember on non-member roles and self", async () => {
    /* eslint-disable-next-line */
    const userService = require("coral-server/models/user");
    const adminUser = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.ADMIN,
    });
    const orgMod = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.MODERATOR,
      moderationScopes: { scoped: false },
    });
    const staffUser = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.STAFF,
    });
    const commenterUser = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.COMMENTER,
    });

    for (const target of [adminUser, orgMod, staffUser, commenterUser]) {
      userService.retrieveUser.mockResolvedValueOnce(target);
      await expect(
        demoteMember(mongo, tenant, siteABMod, target.id, [siteA.id])
      ).rejects.toThrow(UserForbiddenError);
    }

    await expect(
      demoteMember(mongo, tenant, siteABMod, siteABMod.id, [siteA.id])
    ).rejects.toThrow(UserForbiddenError);

    expect(userService.pullUserMembershipScopes).not.toHaveBeenCalled();
    expect(userService.updateUserRole).not.toHaveBeenCalled();
  });

  it("rejects promoteMember on STAFF for non-admin viewers and fails closed on empty scopes", async () => {
    /* eslint-disable-next-line */
    const userService = require("coral-server/models/user");
    const staffUser = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.STAFF,
    });
    const adminUser = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.ADMIN,
    });
    const emptyScopedMod = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.MODERATOR,
      moderationScopes: { scoped: true, siteIDs: [] },
    });

    userService.retrieveUser.mockResolvedValueOnce(staffUser);
    await expect(
      promoteMember(mongo, tenant, siteABMod, staffUser.id, [siteA.id])
    ).rejects.toThrow("Invalid member promotion");

    userService.retrieveUser.mockResolvedValueOnce(staffUser);
    userService.mergeUserMembershipScopes.mockResolvedValueOnce(staffUser);
    userService.updateUserRole.mockResolvedValueOnce({
      ...staffUser,
      role: GQLUSER_ROLE.MEMBER,
    });
    const promoted = await promoteMember(
      mongo,
      tenant,
      adminUser,
      staffUser.id,
      [siteA.id]
    );
    expect(promoted.role).toEqual(GQLUSER_ROLE.MEMBER);

    userService.retrieveUser.mockResolvedValueOnce(member);
    await expect(
      promoteMember(mongo, tenant, emptyScopedMod, member.id, [siteA.id])
    ).rejects.toThrow(UserForbiddenError);

    userService.retrieveUser.mockResolvedValueOnce(promotedMember);
    await expect(
      demoteMember(mongo, tenant, emptyScopedMod, promotedMember.id, [siteA.id])
    ).rejects.toThrow(UserForbiddenError);
  });

  it("rejects promoteMember with empty siteIDs for site-scoped moderators", async () => {
    /* eslint-disable-next-line */
    const userService = require("coral-server/models/user");
    const commenterUser = createUserFixture({
      tenantID,
      role: GQLUSER_ROLE.COMMENTER,
    });

    userService.retrieveUser.mockResolvedValueOnce(commenterUser);
    await expect(
      promoteMember(mongo, tenant, siteABMod, commenterUser.id, [])
    ).rejects.toThrow(UserForbiddenError);

    expect(userService.mergeUserMembershipScopes).not.toHaveBeenCalled();
    expect(userService.updateUserRole).not.toHaveBeenCalled();
  });
});

describe("ban", () => {
  afterEach(jest.clearAllMocks);

  const cache = createMockDataCache();
  const mailer = createMockMailer();
  const rejector = createMockRejector();
  const { ctx: mongo } = createMockMongoContex();
  const tenant = createTenantFixture();
  const tenantID = tenant.id;
  const siteA = createSiteFixture({ tenantID });
  const siteB = createSiteFixture({ tenantID });
  const admin = createUserFixture({ tenantID, role: GQLUSER_ROLE.ADMIN });
  const orgMod = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MODERATOR,
    moderationScopes: { scoped: false },
  });
  const siteAMod = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MODERATOR,
    moderationScopes: { scoped: true, siteIDs: [siteA.id] },
  });
  const emptyScopedMod = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MODERATOR,
    moderationScopes: { scoped: true, siteIDs: [] },
  });
  const commenter = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.COMMENTER,
  });

  /* eslint-disable-next-line */
  const userService = require("coral-server/models/user");

  beforeEach(() => {
    userService.consolidateUserBanStatus.mockReturnValue({
      active: false,
      siteIDs: [],
    });
  });

  it("rejects site moderator banning outside their site scopes", async () => {
    userService.retrieveUser.mockResolvedValue(commenter);

    await expect(
      ban(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        siteAMod,
        commenter.id,
        "msg",
        true,
        [siteB.id]
      )
    ).rejects.toThrow(UserForbiddenError);

    await expect(
      ban(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        siteAMod,
        commenter.id,
        "msg",
        true,
        [siteA.id, siteB.id]
      )
    ).rejects.toThrow(UserForbiddenError);

    await expect(
      ban(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        siteAMod,
        commenter.id,
        "msg",
        true,
        []
      )
    ).rejects.toThrow(UserForbiddenError);

    expect(userService.siteBanUser).not.toHaveBeenCalled();
    expect(userService.banUser).not.toHaveBeenCalled();
    expect(rejector.add).not.toHaveBeenCalled();
  });

  it("fails closed for scoped moderator with empty siteIDs", async () => {
    userService.retrieveUser.mockResolvedValue(commenter);

    await expect(
      ban(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        emptyScopedMod,
        commenter.id,
        "msg",
        true,
        []
      )
    ).rejects.toThrow(UserForbiddenError);

    await expect(
      ban(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        emptyScopedMod,
        commenter.id,
        "msg",
        true,
        [siteA.id]
      )
    ).rejects.toThrow(UserForbiddenError);

    expect(userService.banUser).not.toHaveBeenCalled();
    expect(userService.siteBanUser).not.toHaveBeenCalled();
    expect(rejector.add).not.toHaveBeenCalled();
  });

  it("rejects banning an admin or self", async () => {
    userService.retrieveUser.mockResolvedValueOnce(admin);
    await expect(
      ban(mongo, cache, mailer, rejector, tenant, orgMod, admin.id, "msg", true)
    ).rejects.toThrow(UserForbiddenError);

    userService.retrieveUser.mockResolvedValueOnce(admin);
    await expect(
      ban(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        siteAMod,
        admin.id,
        "msg",
        false,
        [siteA.id]
      )
    ).rejects.toThrow(UserForbiddenError);

    userService.retrieveUser.mockResolvedValueOnce(orgMod);
    await expect(
      ban(
        mongo,
        cache,
        mailer,
        rejector,
        tenant,
        orgMod,
        orgMod.id,
        "msg",
        false
      )
    ).rejects.toThrow(UserForbiddenError);
  });

  it("allows site moderator to ban commenter within their site scope", async () => {
    userService.retrieveUser.mockResolvedValueOnce(commenter);
    userService.siteBanUser.mockResolvedValueOnce(commenter);

    const res = await ban(
      mongo,
      cache,
      mailer,
      rejector,
      tenant,
      siteAMod,
      commenter.id,
      "msg",
      true,
      [siteA.id]
    );

    expect(res.id).toEqual(commenter.id);
    expect(userService.siteBanUser).toHaveBeenCalledTimes(1);
    expect(rejector.add).toHaveBeenCalledTimes(1);
  });
});

describe("updateMembershipScopes", () => {
  afterEach(jest.clearAllMocks);

  const { ctx: mongo } = createMockMongoContex();
  const tenant = createTenantFixture();
  const tenantID = tenant.id;
  const siteA = createSiteFixture({ tenantID });
  const siteB = createSiteFixture({ tenantID });
  const admin = createUserFixture({ tenantID, role: GQLUSER_ROLE.ADMIN });
  const orgMod = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MODERATOR,
    moderationScopes: { scoped: false },
  });
  const siteAMod = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MODERATOR,
    moderationScopes: { scoped: true, siteIDs: [siteA.id] },
  });
  const emptyScopedMod = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MODERATOR,
    moderationScopes: { scoped: true, siteIDs: [] },
  });
  const member = createUserFixture({ tenantID, role: GQLUSER_ROLE.MEMBER });
  const commenter = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.COMMENTER,
  });

  /* eslint-disable-next-line */
  const userService = require("coral-server/models/user");
  /* eslint-disable-next-line */
  const siteService = require("coral-server/models/site");

  it("rejects site-scoped moderators", async () => {
    await expect(
      updateMembershipScopes(mongo, tenant, siteAMod, member.id, [siteA.id])
    ).rejects.toThrow(UserForbiddenError);

    await expect(
      updateMembershipScopes(mongo, tenant, emptyScopedMod, member.id, [
        siteA.id,
      ])
    ).rejects.toThrow(UserForbiddenError);

    expect(userService.updateUserMembershipScopes).not.toHaveBeenCalled();
  });

  it("rejects self updates and non-member targets", async () => {
    await expect(
      updateMembershipScopes(mongo, tenant, admin, admin.id, [siteA.id])
    ).rejects.toThrow(UserForbiddenError);

    userService.retrieveUser.mockResolvedValueOnce(commenter);
    await expect(
      updateMembershipScopes(mongo, tenant, admin, commenter.id, [siteA.id])
    ).rejects.toThrow(UserForbiddenError);

    expect(userService.updateUserMembershipScopes).not.toHaveBeenCalled();
  });

  it("allows admins and org moderators to update member scopes", async () => {
    userService.retrieveUser.mockResolvedValue(member);
    siteService.retrieveManySites.mockResolvedValue([siteA, siteB]);
    userService.updateUserMembershipScopes.mockResolvedValue({
      ...member,
      membershipScopes: { scoped: true, siteIDs: [siteA.id, siteB.id] },
    });

    const adminRes = await updateMembershipScopes(
      mongo,
      tenant,
      admin,
      member.id,
      [siteA.id, siteB.id]
    );
    expect(adminRes.membershipScopes?.siteIDs).toEqual([siteA.id, siteB.id]);

    const orgModRes = await updateMembershipScopes(
      mongo,
      tenant,
      orgMod,
      member.id,
      [siteA.id, siteB.id]
    );
    expect(orgModRes.membershipScopes?.siteIDs).toEqual([siteA.id, siteB.id]);
  });
});

describe("suspend, warn, premod, and sendModMessage target checks", () => {
  afterEach(jest.clearAllMocks);

  const cache = createMockDataCache();
  const mailer = createMockMailer();
  const { ctx: mongo } = createMockMongoContex();
  const tenant = createTenantFixture();
  const tenantID = tenant.id;
  const siteA = createSiteFixture({ tenantID });
  const admin = createUserFixture({ tenantID, role: GQLUSER_ROLE.ADMIN });
  const orgMod = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MODERATOR,
    moderationScopes: { scoped: false },
  });
  const siteAMod = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.MODERATOR,
    moderationScopes: { scoped: true, siteIDs: [siteA.id] },
  });
  const commenter = createUserFixture({
    tenantID,
    role: GQLUSER_ROLE.COMMENTER,
  });

  /* eslint-disable-next-line */
  const userService = require("coral-server/models/user");

  beforeEach(() => {
    userService.consolidateUserSuspensionStatus.mockReturnValue({
      active: false,
    });
    userService.consolidateUserWarningStatus.mockReturnValue({ active: false });
    userService.consolidateUserPremodStatus.mockReturnValue({ active: false });
  });

  it("rejects targeting admin, self, or org moderator by site moderator", async () => {
    // Targeting ADMIN
    userService.retrieveUser.mockResolvedValue(admin);
    await expect(
      suspend(mongo, cache, mailer, tenant, orgMod, admin.id, 3600, "msg")
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      warn(mongo, cache, tenant, orgMod, admin.id, "msg")
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      premod(mongo, cache, tenant, orgMod, admin.id)
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      sendModMessage(mongo, tenant, orgMod, admin.id, "msg")
    ).rejects.toThrow(UserForbiddenError);

    // Targeting self
    userService.retrieveUser.mockResolvedValue(orgMod);
    await expect(
      suspend(mongo, cache, mailer, tenant, orgMod, orgMod.id, 3600, "msg")
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      warn(mongo, cache, tenant, orgMod, orgMod.id, "msg")
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      premod(mongo, cache, tenant, orgMod, orgMod.id)
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      sendModMessage(mongo, tenant, orgMod, orgMod.id, "msg")
    ).rejects.toThrow(UserForbiddenError);

    // Site-scoped moderator targeting org moderator
    userService.retrieveUser.mockResolvedValue(orgMod);
    await expect(
      suspend(mongo, cache, mailer, tenant, siteAMod, orgMod.id, 3600, "msg")
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      warn(mongo, cache, tenant, siteAMod, orgMod.id, "msg")
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      premod(mongo, cache, tenant, siteAMod, orgMod.id)
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      sendModMessage(mongo, tenant, siteAMod, orgMod.id, "msg")
    ).rejects.toThrow(UserForbiddenError);
  });

  it("allows site moderator to moderate a commenter", async () => {
    userService.retrieveUser.mockResolvedValue(commenter);
    userService.suspendUser.mockResolvedValue(commenter);
    userService.warnUser.mockResolvedValue(commenter);
    userService.premodUser.mockResolvedValue(commenter);
    userService.sendModMessageUser.mockResolvedValue(commenter);

    await expect(
      suspend(mongo, cache, mailer, tenant, siteAMod, commenter.id, 3600, "msg")
    ).resolves.toEqual(commenter);
    await expect(
      warn(mongo, cache, tenant, siteAMod, commenter.id, "msg")
    ).resolves.toEqual(commenter);
    await expect(
      premod(mongo, cache, tenant, siteAMod, commenter.id)
    ).resolves.toEqual(commenter);
    await expect(
      sendModMessage(mongo, tenant, siteAMod, commenter.id, "msg")
    ).resolves.toEqual(commenter);
  });

  it("rejects removePremod, removeWarning, and removeSuspension on admin, self, or org moderator by site moderator", async () => {
    userService.consolidateUserPremodStatus.mockReturnValue({ active: true });
    userService.consolidateUserWarningStatus.mockReturnValue({ active: true });
    userService.consolidateUserSuspensionStatus.mockReturnValue({
      active: true,
    });

    // Targeting ADMIN
    userService.retrieveUser.mockResolvedValue(admin);
    await expect(
      removePremod(mongo, cache, tenant, orgMod, admin.id)
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      removeWarning(mongo, cache, tenant, orgMod, admin.id)
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      removeSuspension(mongo, cache, tenant, orgMod, admin.id)
    ).rejects.toThrow(UserForbiddenError);

    // Premodded moderator attempting to lift their own premod (and self for warning/suspension)
    userService.retrieveUser.mockResolvedValue(siteAMod);
    await expect(
      removePremod(mongo, cache, tenant, siteAMod, siteAMod.id)
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      removeWarning(mongo, cache, tenant, siteAMod, siteAMod.id)
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      removeSuspension(mongo, cache, tenant, siteAMod, siteAMod.id)
    ).rejects.toThrow(UserForbiddenError);

    // Site-scoped moderator attempting to lift actions on an org moderator
    userService.retrieveUser.mockResolvedValue(orgMod);
    await expect(
      removePremod(mongo, cache, tenant, siteAMod, orgMod.id)
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      removeWarning(mongo, cache, tenant, siteAMod, orgMod.id)
    ).rejects.toThrow(UserForbiddenError);
    await expect(
      removeSuspension(mongo, cache, tenant, siteAMod, orgMod.id)
    ).rejects.toThrow(UserForbiddenError);

    expect(userService.removeUserPremod).not.toHaveBeenCalled();
    expect(userService.removeUserWarning).not.toHaveBeenCalled();
    expect(userService.removeActiveUserSuspensions).not.toHaveBeenCalled();
  });

  it("allows site moderator to remove premod, warning, and suspension on a commenter", async () => {
    userService.consolidateUserPremodStatus.mockReturnValue({ active: true });
    userService.consolidateUserWarningStatus.mockReturnValue({ active: true });
    userService.consolidateUserSuspensionStatus.mockReturnValue({
      active: true,
    });
    userService.retrieveUser.mockResolvedValue(commenter);
    userService.removeUserPremod.mockResolvedValue(commenter);
    userService.removeUserWarning.mockResolvedValue(commenter);
    userService.removeActiveUserSuspensions.mockResolvedValue(commenter);

    await expect(
      removePremod(mongo, cache, tenant, siteAMod, commenter.id)
    ).resolves.toEqual(commenter);
    await expect(
      removeWarning(mongo, cache, tenant, siteAMod, commenter.id)
    ).resolves.toEqual(commenter);
    await expect(
      removeSuspension(mongo, cache, tenant, siteAMod, commenter.id)
    ).resolves.toEqual(commenter);
  });
});
