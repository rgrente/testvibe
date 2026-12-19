"use server";

import { adminCreateEvent, adminUpdateEvent } from "@testvibe/core";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdminMutation } from "@/lib/session";
import { parseFamilyDateInput } from "@/lib/family-date";

export async function createEventAction(formData: FormData) {
  await requireAdminMutation();
  const personId = Number(formData.get("personId"));
  const type = formData.get("type")?.toString() as
    | "naissance"
    | "décès"
    | "mariage"
    | "résidence"
    | "libre"
    | undefined;
  const label = formData.get("label")?.toString().trim() || null;
  const parsedEventDate = parseFamilyDateInput(formData.get("eventDate")?.toString());
  const description = formData.get("description")?.toString().trim() || null;
  const place = formData.get("place")?.toString().trim() || null;
  const latStr = formData.get("latitude")?.toString().trim();
  const lngStr = formData.get("longitude")?.toString().trim();
  const latitude = latStr ? Number(latStr) : null;
  const longitude = lngStr ? Number(lngStr) : null;
  const rawVisibility = formData.get("visibility")?.toString();
  const visibility =
    rawVisibility === "public" || rawVisibility === "family" || rawVisibility === "private"
      ? rawVisibility
      : undefined;

  if (!personId || !type) {
    redirect(`/admin/persons/${personId}/events?error=champs_requis`);
  }
  if (!parsedEventDate.ok) {
    redirect(`/admin/persons/${personId}/events?error=validation`);
  }
  try {
    await adminCreateEvent({
      personId,
      type,
      label,
      eventDate: parsedEventDate.value,
      description,
      place,
      latitude,
      longitude,
      visibility,
    });
  } catch {
    redirect(`/admin/persons/${personId}/events?error=validation`);
  }
  revalidatePath(`/admin/persons/${personId}/events`);
  redirect(`/admin/persons/${personId}/events`);
}

export async function updateEventAction(formData: FormData) {
  await requireAdminMutation();
  const id = Number(formData.get("id"));
  const personId = Number(formData.get("personId"));
  const type = formData.get("type")?.toString() as
    | "naissance"
    | "décès"
    | "mariage"
    | "résidence"
    | "libre"
    | undefined;
  const label = formData.get("label")?.toString().trim() || null;
  const parsedEventDate = parseFamilyDateInput(formData.get("eventDate")?.toString());
  const description = formData.get("description")?.toString().trim() || null;
  const place = formData.get("place")?.toString().trim() || null;
  const latStr = formData.get("latitude")?.toString().trim();
  const lngStr = formData.get("longitude")?.toString().trim();
  const latitude = latStr ? Number(latStr) : null;
  const longitude = lngStr ? Number(lngStr) : null;
  const rawVisibility = formData.get("visibility")?.toString();
  const visibility =
    rawVisibility === "public" || rawVisibility === "family" || rawVisibility === "private"
      ? rawVisibility
      : undefined;

  if (!id || !personId || !type) {
    redirect(`/admin/persons/${personId}/events?error=champs_requis`);
  }
  if (!parsedEventDate.ok) {
    redirect(`/admin/persons/${personId}/events?error=validation`);
  }
  try {
    await adminUpdateEvent(id, {
      personId,
      type,
      label,
      eventDate: parsedEventDate.value,
      description,
      place,
      latitude,
      longitude,
      visibility,
    });
  } catch {
    redirect(`/admin/persons/${personId}/events?error=validation`);
  }
  revalidatePath(`/admin/persons/${personId}/events`);
  redirect(`/admin/persons/${personId}/events`);
}
