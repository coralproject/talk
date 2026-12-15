import { v1 as uuid } from "uuid";

import { GQLUSER_ROLE } from "coral-server/graph/schema/__generated__/types";

import {
  canModerate,
  canModerateUnscoped,
  getLocalProfile,
  hasLocalProfile,
} from "./helpers";
import { LocalProfile, SSOProfile } from "./user";

const localProfile: LocalProfile = {
  type: "local",
  id: "hans@email.com",
  password: "secret",
  passwordID: uuid(),
};

const ssoProfile: SSOProfile = {
  type: "sso",
  id: "sso-id",
  lastIssuedAt: new Date(0),
};

it("will get the local profile", () => {
  expect(getLocalProfile({ profiles: [localProfile] })).toEqual(localProfile);
});

it("will return undefined when it can't find the local profile", () => {
  expect(getLocalProfile({ profiles: [ssoProfile] })).toBeUndefined();
});

it("will return true when the profile exists", () => {
  expect(hasLocalProfile({ profiles: [localProfile] })).toBeTruthy();
});

it("will get the local profile with the correct email", () => {
  expect(
    getLocalProfile({ profiles: [localProfile] }, localProfile.id)
  ).toEqual(localProfile);
});

it("will return true when the profile exists with the right email", () => {
  expect(
    hasLocalProfile({ profiles: [localProfile] }, localProfile.id)
  ).toBeTruthy();
});

it("will return false when the profile exists with the wrong email", () => {
  expect(
    hasLocalProfile({ profiles: [localProfile] }, "max@email.com")
  ).toBeFalsy();
});

it("will return false when the profile does not exist", () => {
  expect(hasLocalProfile({ profiles: [ssoProfile] })).toBeFalsy();
});

it("will return false when the profile does not exist with an email specified", () => {
  expect(
    hasLocalProfile({ profiles: [ssoProfile] }, "max@email.com")
  ).toBeFalsy();
});

describe("canModerate", () => {
  it("allows admins and unscoped moderators", () => {
    expect(
      canModerate({ role: GQLUSER_ROLE.ADMIN }, { siteID: "site-a" })
    ).toBe(true);
    expect(
      canModerate(
        { role: GQLUSER_ROLE.MODERATOR, moderationScopes: { scoped: false } },
        { siteID: "site-a" }
      )
    ).toBe(true);
  });

  it("enforces site scopes for scoped moderators", () => {
    const scopedMod = {
      role: GQLUSER_ROLE.MODERATOR,
      moderationScopes: { scoped: true, siteIDs: ["site-a"] },
    };
    expect(canModerate(scopedMod, { siteID: "site-a" })).toBe(true);
    expect(canModerate(scopedMod, { siteID: "site-b" })).toBe(false);
    expect(canModerate(scopedMod, { siteID: null })).toBe(false);
  });

  it("fails closed when a scoped moderator has empty siteIDs", () => {
    const emptyScopedMod = {
      role: GQLUSER_ROLE.MODERATOR,
      moderationScopes: { scoped: true, siteIDs: [] },
    };
    expect(canModerate(emptyScopedMod, { siteID: "site-a" })).toBe(false);
    expect(canModerate(emptyScopedMod, {})).toBe(false);
    expect(canModerateUnscoped(emptyScopedMod)).toBe(false);
  });

  it("rejects non-moderator roles", () => {
    expect(
      canModerate({ role: GQLUSER_ROLE.COMMENTER }, { siteID: "site-a" })
    ).toBe(false);
  });
});
