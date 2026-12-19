import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { version } from "../../../../package.json";
import AdminLayout from "./admin/layout";
import RootLayout, { metadata, viewport } from "./layout";

vi.mock("@/lib/session", () => ({
  SESSION_COOKIE_NAME: "admin_session",
  requireAdminMutation: vi.fn(),
  requireAdminSession: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next/font/google", () => ({
  Instrument_Sans: () => ({ variable: "instrument-sans-variable" }),
  JetBrains_Mono: () => ({ variable: "jetbrains-mono-variable" }),
}));

describe("RootLayout", () => {
  it("affiche le nom du site dans un header global avant le contenu", () => {
    const markup = renderToStaticMarkup(
      <RootLayout>
        <main>Contenu de la page</main>
      </RootLayout>,
    );
    const document = new DOMParser().parseFromString(markup, "text/html");
    const header = document.querySelector("body > header");
    const main = document.querySelector("body > main");
    const mobileGridSlot = document.querySelector("body > [data-mobile-grid-slot]");

    expect(header).not.toBeNull();
    expect(header?.querySelector(':scope > a[href="/"]')?.textContent).toContain("Généalogie");
    expect(document.querySelector('nav[aria-label="Navigation mobile"]')?.nextElementSibling).toBe(
      mobileGridSlot,
    );
    expect(mobileGridSlot?.nextElementSibling).toBe(main);
    expect(header?.classList.contains("border-b")).toBe(true);
    expect(header?.classList.contains("h-[52px]")).toBe(true);
    expect(header?.classList.contains("md:flex")).toBe(true);
    expect(document.documentElement.classList.contains("overflow-x-clip")).toBe(true);
    expect(document.body.classList.contains("min-w-0")).toBe(true);
  });

  it("expose les métadonnées françaises et le viewport cover", () => {
    expect(metadata.title).toEqual({
      default: "Arbre généalogique · Généalogie",
      template: "%s · Généalogie",
    });
    expect(viewport).toEqual({
      width: "device-width",
      initialScale: 1,
      viewportFit: "cover",
    });
  });

  it("propose la Timeline dans la navigation principale", () => {
    const markup = renderToStaticMarkup(
      <RootLayout>
        <main>Contenu de la page</main>
      </RootLayout>,
    );
    const document = new DOMParser().parseFromString(markup, "text/html");
    const timelineLink = document.querySelector('header nav a[href="/timeline"]');

    expect(timelineLink?.textContent).toBe("Timeline");
  });

  it("rend l'arbre accessible depuis le nom du site et à côté de la Timeline", () => {
    const markup = renderToStaticMarkup(
      <RootLayout>
        <main>Contenu de la page</main>
      </RootLayout>,
    );
    const document = new DOMParser().parseFromString(markup, "text/html");
    const siteLink = document.querySelector('header a[href="/"]');
    const navigationLinks = Array.from(document.querySelectorAll("header nav a"));

    expect(siteLink?.textContent).toBe("Généalogie");
    expect(navigationLinks.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Arbre", "/"],
      ["Timeline", "/timeline"],
      ["Ce jour-là", "/ce-jour-la"],
      ["Carte", "/carte"],
      ["Statistiques", "/statistiques"],
      ["Mode édition", "/admin"],
    ]);
  });

  it("adapte la navigation aux petits écrans sans débordement horizontal", () => {
    const markup = renderToStaticMarkup(
      <RootLayout>
        <main>Contenu de la page</main>
      </RootLayout>,
    );
    const document = new DOMParser().parseFromString(markup, "text/html");
    const header = document.querySelector("header");
    const navigation = document.querySelector('nav[aria-label="Navigation mobile"]');
    const body = document.querySelector("body");

    expect(header?.classList.contains("hidden")).toBe(true);
    expect(header?.classList.contains("md:flex")).toBe(true);
    expect(navigation?.classList.contains("md:hidden")).toBe(true);
    expect(navigation?.classList.contains("h-[60px]")).toBe(true);
    expect(body?.classList.contains("overflow-x-hidden")).toBe(true);
  });

  it("réserve la première ligne mobile pour laisser le contenu en 1fr et le footer intrinsèque", () => {
    const markup = renderToStaticMarkup(
      <RootLayout>
        <main>Contenu de la page</main>
      </RootLayout>,
    );
    const document = new DOMParser().parseFromString(markup, "text/html");
    const bodyChildren = Array.from(document.body.children).filter(
      (element) => element.tagName !== "SCRIPT",
    );
    const mobileGridSlot = document.querySelector("body > [data-mobile-grid-slot]");

    expect(bodyChildren.map((element) => element.tagName)).toEqual([
      "A",
      "HEADER",
      "NAV",
      "DIV",
      "MAIN",
      "FOOTER",
    ]);
    expect(bodyChildren[0]?.getAttribute("href")).toBe("#main-content");
    expect(bodyChildren[0]?.textContent).toBe("Aller au contenu principal");
    expect(bodyChildren[0]?.classList.contains("fixed")).toBe(true);
    expect(mobileGridSlot?.classList.contains("h-0")).toBe(true);
    expect(mobileGridSlot?.classList.contains("md:hidden")).toBe(true);
    expect(mobileGridSlot?.nextElementSibling?.tagName).toBe("MAIN");
  });

  it("affiche un footer global discret avec la version de l'application", () => {
    const markup = renderToStaticMarkup(
      <RootLayout>
        <main>Contenu de la page</main>
      </RootLayout>,
    );
    const document = new DOMParser().parseFromString(markup, "text/html");
    const body = document.querySelector("body");
    const footer = document.querySelector("body > footer");

    expect(footer?.textContent).toContain(`Version ${version}`);
    expect(footer?.textContent).toContain("Fait avec ❤️");
    expect(footer?.classList.contains("text-xs")).toBe(true);
    expect(footer?.classList.contains("text-[var(--color-muted)]")).toBe(true);
    expect(footer?.querySelector(":scope > .page-container")).not.toBeNull();
    expect(body?.classList.contains("min-h-screen")).toBe(true);
    expect(body?.classList.contains("grid-rows-[auto_1fr_auto]")).toBe(true);
  });

  it("conserve trois lignes de grille avec le layout imbriqué de l'administration", async () => {
    const adminContent = await AdminLayout({
      children: <main>{"Contenu de la page d'administration"}</main>,
    });
    const markup = renderToStaticMarkup(
      <RootLayout>{adminContent}</RootLayout>,
    );
    const document = new DOMParser().parseFromString(markup, "text/html");
    const bodyChildren = Array.from(document.body.children).filter(
      (element) => element.tagName !== "SCRIPT",
    );
    const adminLayout = bodyChildren[4];

    expect(bodyChildren.map((element) => element.tagName)).toEqual([
      "A",
      "HEADER",
      "NAV",
      "DIV",
      "DIV",
      "FOOTER",
    ]);
    expect(adminLayout?.querySelector(":scope > nav")).not.toBeNull();
    expect(adminLayout?.querySelector(":scope > main")?.textContent).toBe(
      "Contenu de la page d'administration",
    );
  });
});
