import { Environment } from "relay-runtime";

import { readAuthOpenerOrigin } from "coral-auth/helpers/authOpenerOrigin";
import { CoralContext } from "coral-framework/lib/bootstrap";
import { createMutation } from "coral-framework/lib/relay";

export interface CompleteAccountInput {
  accessToken: string;
}

export async function commit(
  environment: Environment,
  input: CompleteAccountInput,
  { postMessage, window, sessionStorage }: CoralContext
) {
  const targetOrigin = await readAuthOpenerOrigin(sessionStorage);
  // Never post the access token with targetOrigin "*". If the opener origin
  // was not validated by the server, keep the popup open and do not send.
  if (!targetOrigin) {
    return;
  }

  postMessage.send(
    "setAccessToken",
    input.accessToken,
    window.opener as Window | undefined,
    targetOrigin
  );
  window.close();
}

const CompleteAccountMutation = createMutation("completeAccount", commit);

export default CompleteAccountMutation;
