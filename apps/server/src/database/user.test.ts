import { LOCAL_USER_ID } from "@loomic/shared";
import { expect, it } from "vitest";
import { loadServerEnv } from "../config/env.js";
import { createLocalClientFactory } from "../local-client.js";
import { createLocalRequestAuthenticator } from "./user.js";

it.each([undefined, "Bearer stale-session", "Basic ignored"])(
  "returns the fixed local user with authorization %s",
  async (authorization) => {
    expect(
      await createLocalRequestAuthenticator().authenticate({
        headers: { authorization },
      }),
    ).toMatchObject({ id: LOCAL_USER_ID, accessToken: "local" });
  },
);
it("reuses a file client without credentials", () => {
  const factory = createLocalClientFactory(loadServerEnv({}, {}));
  expect(factory("local")).toBe(factory("stale-session"));
});
