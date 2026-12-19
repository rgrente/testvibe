import { describe, expect, it } from "vitest";
import { createMarkerTooltip, DEFAULT_MAP_TILE_URL, resolveMapTileUrl } from "./LeafletMap";

describe("createMarkerTooltip", () => {
  it("rend les données importées comme du texte et jamais comme du HTML", () => {
    const tooltip = createMarkerTooltip('<img src=x onerror="alert(1)">', "<script>alert(2)</script>");

    expect(tooltip.textContent).toBe(
      '<img src=x onerror="alert(1)"> — <script>alert(2)</script>',
    );
    expect(tooltip.querySelector("img")).toBeNull();
    expect(tooltip.querySelector("script")).toBeNull();
  });
});

describe("resolveMapTileUrl", () => {
  it("retourne OpenStreetMap par défaut si la variable est vide ou absente", () => {
    expect(resolveMapTileUrl(undefined)).toBe(DEFAULT_MAP_TILE_URL);
    expect(resolveMapTileUrl("   ")).toBe(DEFAULT_MAP_TILE_URL);
  });

  it("accepte les URLs http(s) et les chemins relatifs valides", () => {
    expect(resolveMapTileUrl(" https://tiles.example.org/{z}/{x}/{y}.png ")).toBe(
      "https://tiles.example.org/{z}/{x}/{y}.png",
    );
    expect(resolveMapTileUrl("http://localhost:8080/{z}/{x}/{y}.png")).toBe(
      "http://localhost:8080/{z}/{x}/{y}.png",
    );
    expect(resolveMapTileUrl("/tiles/{z}/{x}/{y}.png")).toBe("/tiles/{z}/{x}/{y}.png");
  });

  it("rejette les schémas dangereux et protocole-relatifs", () => {
    expect(resolveMapTileUrl("javascript:alert(1)")).toBe(DEFAULT_MAP_TILE_URL);
    expect(resolveMapTileUrl("data:text/html,<script>alert(1)</script>")).toBe(DEFAULT_MAP_TILE_URL);
    expect(resolveMapTileUrl("//evil.example.com/{z}/{x}/{y}.png")).toBe(DEFAULT_MAP_TILE_URL);
  });
});
