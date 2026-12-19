import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { FamilyDateInput } from "./FamilyDateInput";
import {
  DEATH_BEFORE_BIRTH_ERROR,
  FAMILY_DATE_ERROR_MESSAGES,
} from "@/lib/family-date";

describe("FamilyDateInput", () => {
  it.each(["1954", "2008-06", "1956-04-12"])(
    "préserve exactement la valeur initiale %s et utilise inputMode=text",
    (defaultValue) => {
      render(
        <FamilyDateInput
          id="birthDate"
          name="birthDate"
          label="Date de naissance"
          defaultValue={defaultValue}
        />,
      );

      const input = screen.getByLabelText("Date de naissance");
      expect(input).toHaveValue(defaultValue);
      expect(input).toHaveAttribute("type", "text");
      expect(input).toHaveAttribute("inputmode", "text");
      expect(input).toHaveAttribute("aria-describedby", "birthDate-hint");
      expect(input).not.toHaveAttribute("aria-invalid");
    },
  );

  it("normalise les dates françaises au blur et affiche un aperçu discret", () => {
    render(
      <FamilyDateInput id="birthDate" name="birthDate" label="Date de naissance" />,
    );
    const input = screen.getByLabelText("Date de naissance");

    fireEvent.change(input, { target: { value: "04/1956" } });
    expect(input).toHaveValue("04/1956");
    fireEvent.blur(input);
    expect(input).toHaveValue("1956-04");
    expect(screen.getByText(/Interprété : avril 1956/)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "12/04/1956" } });
    fireEvent.blur(input);
    expect(input).toHaveValue("1956-04-12");
    expect(screen.getByText(/Interprété : 12 avril 1956/)).toBeInTheDocument();
  });

  it.each([
    ["31/04/1956", FAMILY_DATE_ERROR_MESSAGES.invalid_day],
    ["29/02/2023", FAMILY_DATE_ERROR_MESSAGES.invalid_day],
    ["13/1956", FAMILY_DATE_ERROR_MESSAGES.invalid_month],
    ["vers 1950", FAMILY_DATE_ERROR_MESSAGES.invalid_format],
  ])("conserve la saisie fautive %j et annonce l'erreur accessible", (raw, message) => {
    render(
      <FamilyDateInput id="eventDate" name="eventDate" label="Date" />,
    );
    const input = screen.getByLabelText("Date");

    fireEvent.change(input, { target: { value: raw } });
    fireEvent.blur(input);

    expect(input).toHaveValue(raw);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", "eventDate-hint eventDate-error");
    expect(screen.getByRole("alert")).toHaveTextContent(message);

    // Corriger la saisie efface immédiatement l'erreur
    fireEvent.change(input, { target: { value: "1956" } });
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("expose un bouton Effacer >= 44x44 px qui vide le champ et rend le focus", () => {
    render(
      <FamilyDateInput
        id="birthDate"
        name="birthDate"
        label="Date de naissance"
        defaultValue="1954"
      />,
    );
    const input = screen.getByLabelText("Date de naissance");
    const clearButton = screen.getByRole("button", { name: "Effacer date de naissance" });
    expect(clearButton).toHaveClass("min-h-11", "min-w-11");

    fireEvent.click(clearButton);

    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
    expect(
      screen.queryByRole("button", { name: "Effacer date de naissance" }),
    ).not.toBeInTheDocument();
  });

  it("normalise au submit direct et bloque les soumissions invalides avec focus", () => {
    const preventedStates: boolean[] = [];
    const onSubmit = vi.fn((event: React.FormEvent<HTMLFormElement>) => {
      preventedStates.push(event.defaultPrevented);
      event.preventDefault();
    });
    const { container } = render(
      <form onSubmit={onSubmit}>
        <FamilyDateInput id="birthDate" name="birthDate" label="Date de naissance" />
        <FamilyDateInput
          id="deathDate"
          name="deathDate"
          label="Date de décès"
          notBeforeFieldName="birthDate"
          notBeforeErrorMessage={DEATH_BEFORE_BIRTH_ERROR}
        />
        <button type="submit">Enregistrer</button>
      </form>,
    );

    const form = container.querySelector("form")!;
    const birth = screen.getByLabelText("Date de naissance");
    const death = screen.getByLabelText("Date de décès");

    // Soumission invalide : paire inversée (l'événement submit est annulé)
    fireEvent.change(birth, { target: { value: "1954-06" } });
    fireEvent.change(death, { target: { value: "1954-05" } });
    fireEvent.submit(form);
    expect(preventedStates[0]).toBe(true);
    expect(death).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent(DEATH_BEFORE_BIRTH_ERROR);

    // Corriger la naissance retire l'erreur de paire sur le décès
    fireEvent.change(birth, { target: { value: "1954" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Soumission directe sans blur préalable : normalise la date française sans annuler
    fireEvent.change(death, { target: { value: "10/03/1954" } });
    fireEvent.submit(form);
    expect(preventedStates[1]).toBe(false);
    expect(birth).toHaveValue("1954");
    expect(death).toHaveValue("1954-03-10");
  });

  it("focalise le premier champ invalide lors d'un submit avec deux erreurs", () => {
    const preventedStates: boolean[] = [];
    const onSubmit = vi.fn((event: React.FormEvent<HTMLFormElement>) => {
      preventedStates.push(event.defaultPrevented);
      event.preventDefault();
    });
    const { container } = render(
      <form onSubmit={onSubmit}>
        <FamilyDateInput id="birthDate" name="birthDate" label="Date de naissance" />
        <FamilyDateInput id="deathDate" name="deathDate" label="Date de décès" />
      </form>,
    );
    const birth = screen.getByLabelText("Date de naissance");
    const death = screen.getByLabelText("Date de décès");

    fireEvent.change(birth, { target: { value: "31/04/1956" } });
    fireEvent.change(death, { target: { value: "13/1956" } });
    fireEvent.submit(container.querySelector("form")!);

    expect(preventedStates[0]).toBe(true);
    expect(birth).toHaveFocus();
    expect(screen.getAllByRole("alert")).toHaveLength(2);
  });
});
