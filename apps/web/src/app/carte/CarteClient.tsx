"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { MapLocation } from "@testvibe/core";
import MapClient from "@/components/MapClient";

interface CarteClientProps {
  locations: MapLocation[];
  allPersons: { id: number; name: string }[];
  initialPersonId: number | null;
  initialBranch: "none" | "ancestors" | "descendants";
  initialDateFrom: string;
  initialDateTo: string;
  branchPersonIds: number[];
  routePath?: string;
}

export default function CarteClient({
  locations,
  allPersons,
  initialPersonId,
  initialBranch,
  initialDateFrom,
  initialDateTo,
  branchPersonIds,
  routePath = "/carte",
}: CarteClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [dateFrom, setDateFrom] = useState(initialDateFrom);
  const [dateTo, setDateTo] = useState(initialDateTo);
  const [branchMode, setBranchMode] = useState(initialBranch);
  const [selectedPersonId, setSelectedPersonId] = useState<number | null>(initialPersonId);
  const [selectedPersonIds, setSelectedPersonIds] = useState<number[]>(branchPersonIds);

  // Sync branchPersonIds when props change (SSR → client hydration)
  useEffect(() => {
    setSelectedPersonIds(branchPersonIds);
  }, [branchPersonIds]);

  const buildParams = (
    person: number | null,
    branch: string,
    from: string,
    to: string,
  ) => {
    const base = typeof window !== "undefined" ? window.location.search : searchParams.toString();
    const params = new URLSearchParams(base);
    if (person) params.set("person", String(person));
    else params.delete("person");
    if (branch && branch !== "none") params.set("branche", branch);
    else params.delete("branche");
    if (from) params.set("from", from);
    else params.delete("from");
    if (to) params.set("to", to);
    else params.delete("to");
    return params;
  };

  const syncUrlShallow = (
    person: number | null,
    branch: string,
    from: string,
    to: string,
  ) => {
    const params = buildParams(person, branch, from, to);
    const query = params.toString();
    const nextUrl = query ? `${routePath}?${query}` : routePath;
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", nextUrl);
    } else {
      router.replace(nextUrl, { scroll: false });
    }
  };

  // Navigate so the server resolves the selected branch
  const loadBranch = (
    person: number | null,
    branch: "none" | "ancestors" | "descendants",
  ) => {
    if (branch !== "none" && person) {
      const params = buildParams(person, branch, dateFrom, dateTo);
      router.push(`${routePath}?${params.toString()}`);
    } else {
      setSelectedPersonIds([]);
      syncUrlShallow(person, "none", dateFrom, dateTo);
    }
  };

  return (
    <MapClient
      locations={locations}
      selectedPersonIds={selectedPersonIds}
      dateFrom={dateFrom}
      dateTo={dateTo}
      branchMode={branchMode}
      onDateFromChange={(v) => {
        setDateFrom(v);
        syncUrlShallow(selectedPersonId, branchMode, v, dateTo);
      }}
      onDateToChange={(v) => {
        setDateTo(v);
        syncUrlShallow(selectedPersonId, branchMode, dateFrom, v);
      }}
      onBranchModeChange={(v) => {
        setBranchMode(v);
        loadBranch(selectedPersonId, v);
      }}
      onResetFilters={() => {
        setDateFrom("");
        setDateTo("");
        setBranchMode("none");
        setSelectedPersonId(null);
        setSelectedPersonIds([]);
        syncUrlShallow(null, "none", "", "");
      }}
      allPersons={allPersons}
      selectedPersonId={selectedPersonId}
      onSelectPerson={(id) => {
        setSelectedPersonId(id);
        if (!id) loadBranch(null, "none");
        else if (branchMode !== "none") loadBranch(id, branchMode);
        else syncUrlShallow(id, branchMode, dateFrom, dateTo);
      }}
    />
  );
}
