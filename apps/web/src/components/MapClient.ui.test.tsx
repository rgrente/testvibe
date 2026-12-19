import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import type { MapLocation } from "@testvibe/core";
import type { MapFocusTarget } from "./LeafletMap";

const mapState = vi.hoisted(() => ({ lastFocus: null as MapFocusTarget | null }));

vi.mock("./LeafletMap", () => ({
  default: ({
    locations,
    onMarkerClick,
    focusTarget,
  }: {
    locations: MapLocation[];
    onMarkerClick: (group: MapLocation[]) => void;
    focusTarget?: MapFocusTarget | null;
  }) => {
    mapState.lastFocus = focusTarget ?? null;
    return (
      <div>
        <button type="button" onClick={() => onMarkerClick(locations)}>
          Marqueur Rennes ({locations.length})
        </button>
        <span data-testid="mock-focus">
          {focusTarget ? `${focusTarget.latitude},${focusTarget.longitude}#${focusTarget.nonce}` : "none"}
        </span>
      </div>
    );
  },
}));

import MapClient from "./MapClient";

const locations: MapLocation[] = [
  {
    eventId: 7,
    source: "event",
    personId: 2,
    personName: "Martine Renault",
    type: "naissance",
    label: null,
    eventDate: "1958-09-03",
    place: "Rennes (35)",
    latitude: 48.1173,
    longitude: -1.6778,
  },
  {
    eventId: 8,
    source: "event",
    personId: 3,
    personName: "Romain Grente",
    type: "résidence",
    label: null,
    eventDate: "1984",
    place: "Rennes (35)",
    latitude: 48.1173,
    longitude: -1.6778,
  },
];

describe("MapClient UI", () => {
  it("affiche tous les événements d'un cluster avec liens profil, coordonnées AA et légende", async () => {
    render(
      <MapClient
        locations={locations}
        selectedPersonIds={[]}
        dateFrom=""
        dateTo=""
        branchMode="none"
        onDateFromChange={vi.fn()}
        onDateToChange={vi.fn()}
        onBranchModeChange={vi.fn()}
        onResetFilters={vi.fn()}
        allPersons={[
          { id: 2, name: "Martine Renault" },
          { id: 3, name: "Romain Grente" },
        ]}
        selectedPersonId={null}
        onSelectPerson={vi.fn()}
      />,
    );

    expect(screen.getByRole("region", { name: "Filtres de la carte" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Carte des origines" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Légende des marqueurs" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Liste des événements (2)" })).toBeInTheDocument();
    expect(screen.getByLabelText("De")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("De")).toHaveAttribute("inputmode", "numeric");
    expect(screen.getByRole("button", { name: "Réinitialiser les filtres" })).toBeDisabled();

    fireEvent.click(await screen.findByRole("button", { name: "Marqueur Rennes (2)" }));
    const dialog = await screen.findByRole("dialog", { name: "Détail du lieu Rennes (35)" });
    expect(within(dialog).getByText("2 événements")).toBeInTheDocument();
    expect(within(dialog).getByText("48.1173, -1.6778")).toHaveClass("text-slate-600");
    expect(within(dialog).getByText("48.1173, -1.6778")).not.toHaveClass("text-slate-400");
    expect(within(dialog).getByRole("link", { name: "Martine Renault" })).toHaveAttribute("href", "/persons/2");
    expect(within(dialog).getByRole("link", { name: "Romain Grente" })).toHaveAttribute("href", "/persons/3");
    expect(screen.getByRole("button", { name: "Fermer le détail" })).toHaveClass("min-h-11", "min-w-11");
  });

  it("couple Voir sur la carte à focusTarget et active Réinitialiser les filtres", async () => {
    const onReset = vi.fn();
    render(
      <MapClient
        locations={locations}
        selectedPersonIds={[]}
        dateFrom="1950"
        dateTo=""
        branchMode="none"
        onDateFromChange={vi.fn()}
        onDateToChange={vi.fn()}
        onBranchModeChange={vi.fn()}
        onResetFilters={onReset}
        allPersons={[
          { id: 2, name: "Martine Renault" },
          { id: 3, name: "Romain Grente" },
        ]}
        selectedPersonId={null}
        onSelectPerson={vi.fn()}
      />,
    );

    const resetButton = screen.getByRole("button", { name: "Réinitialiser les filtres" });
    expect(resetButton).toBeEnabled();
    expect(resetButton).toHaveClass("min-h-11");

    await screen.findByTestId("mock-focus");
    fireEvent.click(screen.getAllByRole("button", { name: "Voir sur la carte" })[0]);
    await waitFor(() => expect(screen.getByTestId("mock-focus")).toHaveTextContent("48.1173,-1.6778#1"));
    expect(screen.getByRole("dialog", { name: "Détail du lieu Rennes (35)" })).toBeInTheDocument();

    fireEvent.click(resetButton);
    expect(onReset).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog", { name: "Détail du lieu Rennes (35)" })).not.toBeInTheDocument();
  });
});
