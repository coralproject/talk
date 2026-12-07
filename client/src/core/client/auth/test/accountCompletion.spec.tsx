import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import sinon from "sinon";

import { pureMerge } from "coral-common/common/lib/utils";
import { GQLResolver } from "coral-framework/schema";
import {
  createAccessToken,
  createResolversStub,
  CreateTestRendererParams,
} from "coral-framework/testHelpers";

import { createContext } from "./create";
import customRenderAppWithContext from "./customRenderAppWithContext";
import { settings } from "./fixtures";
import mockWindow from "./mockWindow";

let windowMock: ReturnType<typeof mockWindow>;

const accessToken = createAccessToken();
const viewer = { id: "me", profiles: [] };

const publisherOrigin = "https://publisher.example";

async function createTestRenderer(
  params: CreateTestRendererParams<GQLResolver> = {},
  options: { authOpenerOrigin?: string | null } = {}
) {
  const { context } = createContext({
    ...params,
    resolvers: pureMerge(
      createResolversStub<GQLResolver>({
        Query: {
          settings: () => settings,
          viewer: () => viewer,
        },
      }),
      params.resolvers
    ),
    initLocalState: (localRecord, source, environment) => {
      localRecord.setValue("CREATE_PASSWORD", "view");
      localRecord.setValue(accessToken, "accessToken");
      if (params.initLocalState) {
        params.initLocalState(localRecord, source, environment);
      }
    },
  });
  if (options.authOpenerOrigin !== null) {
    await context.sessionStorage.setItem(
      "authOpenerOrigin",
      options.authOpenerOrigin ?? publisherOrigin
    );
  }
  const sendSpy = sinon.spy(context.postMessage, "send");
  const readOpenerOriginSpy = sinon.spy(context.sessionStorage, "getItem");
  customRenderAppWithContext(context);
  return {
    context,
    sendSpy,
    readOpenerOriginSpy,
  };
}

beforeEach(async () => {
  windowMock = mockWindow();
});

afterEach(async () => {
  windowMock.restore();
});

it("renders addEmailAddress view", async () => {
  await createTestRenderer();
  const addEmailAddressContainer = await screen.findByTestId(
    "addEmailAddress-container"
  );
  expect(addEmailAddressContainer).toBeVisible();
});

it("renders createUsername view", async () => {
  await createTestRenderer({
    resolvers: {
      Query: {
        viewer: () =>
          pureMerge(viewer, {
            email: "hans@test.com",
          }),
      },
    },
  });
  const usernameTextField = await screen.findByRole("textbox", {
    name: "Username",
  });
  const createUsernameButton = screen.getByRole("button", {
    name: "Create username",
  });
  expect(usernameTextField).toBeVisible();
  expect(createUsernameButton).toBeVisible();
});

it("renders createPassword view", async () => {
  await createTestRenderer({
    resolvers: {
      Query: {
        viewer: () =>
          pureMerge(viewer, {
            email: "hans@test.com",
            username: "hans",
          }),
      },
    },
  });
  const createPasswordTitle = await screen.findByText("Create a password");
  const createPasswordDescription = screen.getByText(
    "To protect against unauthorized changes to your account, we require users to create a password."
  );
  const createPasswordButton = screen.getByRole("button", {
    name: "Create password",
  });
  expect(createPasswordTitle).toBeVisible();
  expect(createPasswordDescription).toBeVisible();
  expect(createPasswordButton).toBeVisible();
});

it("renders account linking view", async () => {
  await createTestRenderer({
    resolvers: {
      Query: {
        viewer: () =>
          pureMerge(viewer, {
            email: "",
            username: "hans",
            duplicateEmail: "my@email.com",
          }),
      },
    },
  });
  const linkAccountContainer = await screen.findByTestId(
    "linkAccount-container"
  );
  expect(linkAccountContainer).toBeVisible();
  const email = screen.getByText("my@email.com", { exact: false });
  expect(email).toBeVisible();
});

it("renders account linking view, but then switch to add email view", async () => {
  await createTestRenderer({
    resolvers: {
      Query: {
        viewer: () =>
          pureMerge(viewer, {
            email: "",
            username: "hans",
            duplicateEmail: "my@email.com",
          }),
      },
    },
  });
  const linkAccountContainer = await screen.findByTestId(
    "linkAccount-container"
  );
  expect(linkAccountContainer).toBeVisible();

  const button = screen.getByRole("button", {
    name: "Use a different email address",
  });
  userEvent.click(button);

  const emailAddressTextField = await screen.findByRole("textbox", {
    name: "Email address",
  });
  const addEmailAddressButton = screen.getByRole("button", {
    name: "Add email address",
  });
  expect(emailAddressTextField).toBeVisible();
  expect(addEmailAddressButton).toBeVisible();
});

it("do not render createPassword view when local auth is disabled", async () => {
  await createTestRenderer({
    resolvers: {
      Query: {
        viewer: () =>
          pureMerge(viewer, {
            email: "hans@test.com",
            username: "hans",
          }),

        settings: () =>
          pureMerge(settings, {
            auth: {
              integrations: {
                local: {
                  enabled: false,
                },
              },
            },
          }),
      },
    },
  });
  // Wait till window is closed.
  await waitFor(() => expect(windowMock.closeStub.called).toBe(true));
});

it("send back access token", async () => {
  const { sendSpy } = await createTestRenderer({
    resolvers: {
      Query: {
        viewer: () =>
          pureMerge(viewer, {
            email: "hans@test.com",
            username: "hans",
            profiles: [{ __typename: "LocalProfile" }],
          }),
      },
    },
  });

  // Wait till window is closed.
  await waitFor(() => expect(windowMock.closeStub.called).toBe(true));

  expect(
    sendSpy.calledWithExactly(
      "setAccessToken",
      accessToken,
      window.opener,
      publisherOrigin
    )
  ).toBe(true);
  expect(
    sendSpy
      .getCalls()
      .some((call) => call.args[0] === "setAccessToken" && call.args[3] === "*")
  ).toBe(false);
});

it("does not send the access token without a validated opener origin", async () => {
  const { sendSpy, readOpenerOriginSpy } = await createTestRenderer(
    {
      resolvers: {
        Query: {
          viewer: () =>
            pureMerge(viewer, {
              email: "hans@test.com",
              username: "hans",
              profiles: [{ __typename: "LocalProfile" }],
            }),
        },
      },
    },
    { authOpenerOrigin: null }
  );

  await waitFor(() =>
    expect(readOpenerOriginSpy.calledWith("authOpenerOrigin")).toBe(true)
  );
  expect(windowMock.closeStub.called).toBe(false);
  expect(
    sendSpy.getCalls().some((call) => call.args[0] === "setAccessToken")
  ).toBe(false);
});
