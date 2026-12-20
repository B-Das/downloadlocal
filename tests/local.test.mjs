import { expect, test } from "vitest";
import { canonical, instagramAccessDenied } from "../local/source.mjs";
test("distinguishes restricted Instagram Reels from extraction failures", () => {
  const reel = canonical("https://instagram.com/reel/Example1/?igsh=a");
  const error = {
    stderr:
      "ERROR: [Instagram] Example1: This content isn't available to everyone: It can't be seen by certain audiences.",
  };
  expect(instagramAccessDenied(reel, error)).toBe(true);
  expect(instagramAccessDenied(reel, { stderr: "Timeout" })).toBe(false);
  expect(instagramAccessDenied(reel, new Error())).toBe(false);
  expect(
    instagramAccessDenied(canonical("https://facebook.com/reel/123"), error),
  ).toBe(false);
});
test("normalizes public links and removes tracking", () => {
  expect(canonical("https://instagram.com/name/p/JK_l-3/?igsh=a").href).toBe(
    "https://www.instagram.com/p/JK_l-3/",
  );
  expect(
    canonical("https://m.facebook.com/photo.php?fbid=123&set=a.2").href,
  ).toBe("https://www.facebook.com/photo/?fbid=123");
  expect(
    canonical("https://facebook.com/share/r/AB12/?mibextid=foo").pathname,
  ).toBe("/share/r/AB12/");
  expect(
    canonical(
      "https://facebook.com/permalink.php?story_fbid=pfbidABC&id=12",
    ).searchParams.get("id"),
  ).toBe("12");
});
test("rejects unrelated, ambiguous and non-post URLs", () => {
  for (const path of [
    "facebook.com.evil/share/p/a",
    "user@instagram.com/p/a",
    "instagram.com:444/reel/a",
    "facebook.com/photo?fbid=1&fbid=2",
    "facebook.com/login",
    "instagram.com/profile",
    "facebook.com/share/p/a%2fb",
  ])
    expect(() => canonical("https://" + path)).toThrow();
});
