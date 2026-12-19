import { afterEach, beforeEach } from "vitest";
import { cleanup } from "@testing-library/react";

beforeEach(() => {
  process.env.ADMIN_ORIGIN = "https://family.example";
});

afterEach(() => {
  cleanup();
});
