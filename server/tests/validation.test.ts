import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  ALUMNI_REQUEST_STATUSES,
  EXAM_TYPES,
  REPORT_STATUSES,
  RESOURCE_TYPES,
  ROLES,
  SEMESTERS,
  VERIFICATION_STATUSES,
  computeContentHash,
  isAllowedStudentEmail,
  isValidEmail,
  isValidUuid,
  normalizeAcademicYear,
  slugifyDepartment,
} from "../src/utils/validation";

describe("domain constants", () => {
  it("exports canonical v1 enum lists", () => {
    assert.deepEqual(ROLES, ["student", "moderator", "admin"]);
    assert.deepEqual(RESOURCE_TYPES, ["past_exam", "notes", "slides", "other"]);
    assert.deepEqual(VERIFICATION_STATUSES, [
      "unverified",
      "verified",
      "taken_down",
    ]);
    assert.deepEqual(SEMESTERS, ["semester_1", "semester_2", "summer"]);
    assert.deepEqual(EXAM_TYPES, [
      "midterm",
      "final",
      "quiz",
      "assignment",
      "other",
    ]);
    assert.deepEqual(ALUMNI_REQUEST_STATUSES, [
      "pending",
      "approved",
      "rejected",
    ]);
    assert.deepEqual(REPORT_STATUSES, ["open", "resolved", "dismissed"]);
  });
});

describe("slugifyDepartment", () => {
  it("normalizes department names into clean URL slugs", () => {
    assert.equal(slugifyDepartment("Computer Science"), "computer-science");
    assert.equal(
      slugifyDepartment("  Electrical & Computer Eng.  "),
      "electrical-computer-eng"
    );
    assert.equal(slugifyDepartment("Mathematics"), "mathematics");
  });
});

describe("normalizeAcademicYear", () => {
  it("normalizes supported academic year formats", () => {
    assert.equal(normalizeAcademicYear("2024/25"), "2024/25");
    assert.equal(normalizeAcademicYear("2024-2025"), "2024/25");
    assert.equal(normalizeAcademicYear("2024/2025"), "2024/25");
    assert.equal(normalizeAcademicYear(" 2024 - 25 "), "2024/25");
    assert.equal(normalizeAcademicYear("2025"), "2025");
    assert.equal(normalizeAcademicYear("1999/00"), "1999/00");
  });

  it("rejects invalid or non-consecutive academic years", () => {
    assert.equal(normalizeAcademicYear(""), null);
    assert.equal(normalizeAcademicYear("2024/27"), null);
    assert.equal(normalizeAcademicYear("2025/2024"), null);
    assert.equal(normalizeAcademicYear("24/25"), null);
    assert.equal(normalizeAcademicYear("abc"), null);
    assert.equal(normalizeAcademicYear("1800"), null);
  });
});

describe("isValidEmail and isAllowedStudentEmail", () => {
  it("validates email syntax", () => {
    assert.equal(isValidEmail("ada@university.edu.et"), true);
    assert.equal(isValidEmail("  user+tag@example.org  "), true);
    assert.equal(isValidEmail(""), false);
    assert.equal(isValidEmail("not-an-email"), false);
    assert.equal(isValidEmail("a@b@c.edu"), false);
    assert.equal(isValidEmail("user@localhost"), false);
    assert.equal(isValidEmail("user@.edu"), false);
  });

  it("matches exact and subdomain university email domains case-insensitively", () => {
    const allowed = ["aau.edu.et", "@CS.Example.EDU"];
    assert.equal(isAllowedStudentEmail("student@aau.edu.et", allowed), true);
    assert.equal(
      isAllowedStudentEmail("student@mail.aau.edu.et", allowed),
      true
    );
    assert.equal(
      isAllowedStudentEmail("STUDENT@cs.example.edu", allowed),
      true
    );
    assert.equal(isAllowedStudentEmail("user@gmail.com", allowed), false);
    assert.equal(
      isAllowedStudentEmail("user@fakeaau.edu.et", allowed),
      false
    );
    assert.equal(isAllowedStudentEmail("student@aau.edu.et", []), false);
  });
});

describe("computeContentHash", () => {
  it("computes SHA-256 hex digest", () => {
    const buffer = Buffer.from("camparc-test-pdf");
    const expected = createHash("sha256").update(buffer).digest("hex");
    assert.equal(computeContentHash(buffer), expected);
    assert.equal(computeContentHash(buffer).length, 64);
  });
});

describe("isValidUuid", () => {
  it("accepts valid UUIDs and rejects malformed strings", () => {
    assert.equal(
      isValidUuid("550e8400-e29b-41d4-a716-446655440000"),
      true
    );
    assert.equal(
      isValidUuid("  550E8400-E29B-41D4-A716-446655440000  "),
      true
    );
    assert.equal(isValidUuid("not-a-uuid"), false);
    assert.equal(isValidUuid("550e8400-e29b-41d4-a716-44665544000g"), false);
    assert.equal(isValidUuid(""), false);
  });
});
