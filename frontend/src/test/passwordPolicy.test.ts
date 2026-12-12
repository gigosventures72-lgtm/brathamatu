import { describe, expect, it } from "vitest";
import { passwordPolicyError } from "../lib/auth/passwordPolicy";

describe("passwordPolicyError", () => {
  it("accepts a password meeting the full policy", () => {
    expect(passwordPolicyError("Stocktake1!")).toBeNull();
  });

  it("rejects passwords shorter than 8 characters", () => {
    expect(passwordPolicyError("Ab1!")).toBe("Use at least 8 characters.");
  });

  it("rejects passwords without a lowercase letter", () => {
    expect(passwordPolicyError("PASSWORD1!")).toBe("Include a lowercase letter.");
  });

  it("rejects passwords without an uppercase letter", () => {
    expect(passwordPolicyError("password1!")).toBe("Include an uppercase letter.");
  });

  it("rejects passwords without a number", () => {
    expect(passwordPolicyError("Password!")).toBe("Include a number.");
  });

  it("rejects passwords without a symbol", () => {
    expect(passwordPolicyError("Password1")).toBe("Include a symbol.");
  });
});
