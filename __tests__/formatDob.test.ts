import { describe, it, expect } from "vitest";
import { formatDob } from "@/lib/formatDob";

describe("formatDob (m10)", () => {
  it("returns YYYY-MM-DD for an ISO datetime string", () => {
    expect(formatDob("1990-05-12T00:00:00.000Z")).toBe("1990-05-12");
  });

  it("passes a bare date through", () => {
    expect(formatDob("1990-05-12")).toBe("1990-05-12");
  });

  it("returns a dash for null / undefined / non-string dob", () => {
    expect(formatDob(null)).toBe("—");
    expect(formatDob(undefined)).toBe("—");
    expect(formatDob(19900512)).toBe("—");
    expect(formatDob({})).toBe("—");
  });

  it("returns a dash for an empty string", () => {
    expect(formatDob("")).toBe("—");
  });
});
