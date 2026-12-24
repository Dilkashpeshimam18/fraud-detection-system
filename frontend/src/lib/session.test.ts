import { describe, expect, it } from "vitest";
import { loginPath, safeReturnPath } from "./session";

describe("safeReturnPath", () => {
  it("keeps dashboard paths with their query", () => {
    expect(safeReturnPath("/alerts?id=7")).toBe("/alerts?id=7");
  });

  it.each([
    "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/x/..//evil.example",
    "javascript:alert(1)", "/login?next=/login", "/api/auth/logout", "/", "", undefined, ["/alerts"],
  ])("replaces %j with the overview", (value) => {
    expect(safeReturnPath(value)).toBe("/dashboard");
  });
});

it("loginPath omits the default destination", () => {
  expect(loginPath("/dashboard")).toBe("/login");
  expect(loginPath("/model")).toBe("/login?next=%2Fmodel");
});
