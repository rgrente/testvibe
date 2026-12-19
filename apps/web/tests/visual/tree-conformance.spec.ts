import { expect, test, type Locator, type Page } from "@playwright/test";

type Geometry = { x: number; y: number; width: number; height: number };

async function expectGeometry(locator: Locator, reference: Geometry) {
  const actual = await locator.boundingBox();
  expect(actual).not.toBeNull();
  for (const key of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(actual![key] - reference[key]), `${key} de ${await locator.getAttribute("data-testid") ?? "l’élément"}`).toBeLessThanOrEqual(8);
  }
}

async function openFixture(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await page.goto("/visual-fixtures/tree");
  expect(response?.status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);
}

test("référence 1a — 1264×730", async ({ page }) => {
  await page.setViewportSize({ width: 1264, height: 730 });
  await openFixture(page);
  await page.getByRole("button", { name: "Afficher tout l’arbre" }).click();

  await expect(page.getByTestId("family-tree-canvas-desktop")).toBeVisible();
  await expect(page.getByText("10 personnes")).toBeVisible();
  await expect(page.locator(".react-flow__minimap-node")).toHaveCount(10);
  await expectGeometry(page.getByTestId("family-tree-canvas-desktop"), { x: 0, y: 190, width: 1264, height: 600 });
  await expectGeometry(page.getByRole("button", { name: "Ajuster l’arbre" }), { x: 161, y: 697, width: 73, height: 44 });
  await expect(page).toHaveScreenshot("tree-desktop-1264x730.png");
});

test("référence 1b — 390×844", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFixture(page);

  await expect(page.getByRole("heading", { level: 2, name: "Romain Grente" })).toBeVisible();
  await expect(page.getByText("+2")).toHaveCount(0);
  await expect(page.getByTestId("mobile-siblings").getByRole("listitem")).toHaveCount(3);
  await expectGeometry(page.getByRole("heading", { level: 2, name: "Romain Grente" }), { x: 16, y: 202, width: 358, height: 21.3 });
  await expectGeometry(page.getByTestId("mobile-generation--1"), { x: 16, y: 328.8, width: 358, height: 203.5 });
  await expectGeometry(page.getByTestId("mobile-siblings"), { x: 16, y: 744, width: 358, height: 145.5 });
  await expect(page).toHaveScreenshot("tree-mobile-390x844.png");
});
