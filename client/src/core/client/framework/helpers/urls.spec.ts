import { buildEmbedAuthURL } from "./urls";

it("includes the opener origin on the embed auth URL", () => {
  expect(
    buildEmbedAuthURL(
      "https://coral.example.com",
      "SIGN_IN",
      "https://news.example.com"
    )
  ).toBe(
    "https://coral.example.com/embed/auth?view=SIGN_IN&origin=https%3A%2F%2Fnews.example.com"
  );
});
