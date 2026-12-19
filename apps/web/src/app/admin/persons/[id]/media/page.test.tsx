import { isValidElement, type ReactElement, type ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const coreMocks = vi.hoisted(() => ({
  adminGetPerson: vi.fn(),
  adminListMediaByPerson: vi.fn(),
}));

vi.mock("@testvibe/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@testvibe/core")>(),
  adminGetPerson: coreMocks.adminGetPerson,
  adminListMediaByPerson: coreMocks.adminListMediaByPerson,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next/image", () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean }) => {
    const rest = { ...props };
    delete rest.fill;
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...rest} alt={props.alt ?? ""} />;
  },
}));

import PersonMediaPage from "./page";
import { MediaUploadForm } from "../../../../../components/MediaUploadForm";

function findUploadElement(node: ReactNode): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findUploadElement(child);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  if (node.type === MediaUploadForm) {
    return node as ReactElement<Record<string, unknown>>;
  }
  return findUploadElement((node as ReactElement<Record<string, unknown>>).props.children as ReactNode);
}

describe("PersonMediaPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    coreMocks.adminGetPerson.mockResolvedValue({
      id: 7,
      firstName: "Marie",
      lastName: "Curie",
      visibility: "public",
    });
  });

  it("ne passe aucune prop fonction à MediaUploadForm et affiche l'état vide français", async () => {
    coreMocks.adminListMediaByPerson.mockResolvedValue([]);
    const tree = await PersonMediaPage({ params: Promise.resolve({ id: "7" }) });

    const uploadEl = findUploadElement(tree);
    expect(uploadEl).not.toBeNull();
    expect(uploadEl!.props).toEqual({ personId: 7 });
    expect("onUploadSuccess" in uploadEl!.props).toBe(false);

    render(tree);
    expect(screen.getByText("Aucun média associé à Marie Curie")).toBeInTheDocument();
    expect(
      screen.getByText("Ajoutez une photo ou un document PDF à l’aide du formulaire ci-dessus."),
    ).toBeInTheDocument();
  });

  it("affiche les boutons Supprimer en permanence sans opacity-0 ni group-hover", async () => {
    coreMocks.adminListMediaByPerson.mockResolvedValue([
      {
        id: 1,
        personId: 7,
        eventId: null,
        filename: "portrait.jpg",
        originalName: "Portrait 1903.jpg",
        mimeType: "image/jpeg",
        size: 12288,
        createdAt: "2026-01-01T00:00:00.000Z",
        visibility: "public",
      },
      {
        id: 2,
        personId: 7,
        eventId: null,
        filename: "acte.pdf",
        originalName: "Acte naissance.pdf",
        mimeType: "application/pdf",
        size: 24576,
        createdAt: "2026-01-01T00:00:00.000Z",
        visibility: "family",
      },
    ]);

    const tree = await PersonMediaPage({ params: Promise.resolve({ id: "7" }) });
    const { container } = render(tree);

    expect(container.innerHTML).not.toContain("opacity-0");
    expect(container.innerHTML).not.toContain("group-hover");
    expect(container.innerHTML).not.toContain("transition-opacity");

    expect(screen.getByText("Public")).toBeInTheDocument();
    expect(screen.getByText("Famille · Masqué en consultation publique")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Supprimer le média Portrait 1903.jpg" })).toHaveClass(
      "min-h-11",
      "min-w-11",
    );
    expect(screen.getByRole("button", { name: "Supprimer le média Acte naissance.pdf" })).toHaveClass(
      "min-h-11",
      "min-w-11",
    );
    expect(screen.getByRole("link", { name: "Ouvrir" })).toHaveClass("min-h-11");
  });

  it("affiche le bandeau d'héritage et masque les vignettes publiques quand la personne est Famille", async () => {
    coreMocks.adminGetPerson.mockResolvedValue({
      id: 7,
      firstName: "Léni",
      lastName: "Famille",
      visibility: "family",
    });
    coreMocks.adminListMediaByPerson.mockResolvedValue([
      {
        id: 1,
        personId: 7,
        eventId: null,
        filename: "portrait.jpg",
        originalName: "Portrait public.jpg",
        mimeType: "image/jpeg",
        size: 12288,
        createdAt: "2026-01-01T00:00:00.000Z",
        visibility: "public",
      },
    ]);

    const tree = await PersonMediaPage({ params: Promise.resolve({ id: "7" }) });
    render(tree);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Cette personne est actuellement réglée sur « Famille » (Masqué en consultation publique)",
    );
    expect(screen.getByText("Masqué en consultation publique")).toBeInTheDocument();
  });
});
