import { createContext, useCallback, useEffect, useState } from "react";
import { readCopy, writeCopy } from "./ledgerCache";
import { must } from "./net";
import { supabase } from "./supabase";
import { dateValue, onDay } from "./money";
import type { Expense } from "./types";

/**
 * Trips: travel spending kept apart from your monthly budget. Expenses with a trip_id
 * don't count towards monthly totals, Safe to spend, pots or insights; each trip has its
 * own budget and screen. Foreign charges captured during a trip are filed under it.
 */

export type Trip = {
  id: string;
  name: string;
  emoji: string;
  /** "YYYY-MM-DD", both inclusive. */
  start_date: string;
  end_date: string;
  /** SGD, optional. */
  budget: number | null;
};

export type TripDraft = Omit<Trip, "id"> & { id?: string };

/** The trip happening today, if any (the most recently started one if two overlap). */
export function activeTrip(trips: Trip[], today = dateValue()) {
  return (
    trips
      .filter((t) => t.start_date <= today && today <= t.end_date)
      .sort((a, b) => (a.start_date < b.start_date ? 1 : -1))[0] ?? null
  );
}

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((onDay(b).getTime() - onDay(a).getTime()) / DAY);

export type TripStats = {
  spent: number;
  days: number;
  /** Day number today (1-based) if the trip is on, else null. */
  dayOf: number | null;
  daysLeft: number | null;
  /** Budget left (negative = over). */
  left: number | null;
  /** What you can spend per day for the rest of the trip, today included. */
  perDayLeft: number | null;
  status: "upcoming" | "on" | "done";
};

export function tripStats(trip: Trip, expenses: Expense[], today = dateValue()): TripStats {
  const spent = expenses.reduce((s, e) => s + e.amount, 0);
  const days = daysBetween(trip.start_date, trip.end_date) + 1;
  const status = today < trip.start_date ? "upcoming" : today > trip.end_date ? "done" : "on";
  const dayOf = status === "on" ? daysBetween(trip.start_date, today) + 1 : null;
  const daysLeft = dayOf === null ? null : days - dayOf + 1;
  const left = trip.budget === null ? null : trip.budget - spent;
  return {
    spent,
    days,
    dayOf,
    daysLeft,
    left,
    perDayLeft: left === null ? null : status === "upcoming" ? left / days : daysLeft ? Math.max(0, left) / daysLeft : null,
    status,
  };
}

/** "12 – 20 Dec" (or with months/years when they differ). */
export function tripDates(t: Pick<Trip, "start_date" | "end_date">) {
  const a = onDay(t.start_date);
  const b = onDay(t.end_date);
  const sameYear = a.getFullYear() === b.getFullYear();
  const sameMonth = sameYear && a.getMonth() === b.getMonth();
  const end = b.toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric" });
  const start = a.toLocaleDateString("en-SG", sameMonth ? { day: "numeric" } : sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
  return `${start} – ${end}`;
}

/** Your trips, for the "Move to trip" picker when editing an expense. */
export const TripsContext = createContext<Trip[]>([]);

const toTrip = (t: Trip): Trip => ({ ...t, budget: t.budget === null ? null : Number(t.budget) });

/** Your trips, newest first: load, save, delete. */
export function useTrips(userId: string) {
  // Starts from this phone's copy, so entries logged offline still go to the trip you're on.
  const [trips, setTrips] = useState<Trip[]>(() => readCopy<Trip[]>(userId, "trips") ?? []);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("trips").select("*").order("start_date", { ascending: false });
    if (error || !data) return;
    const next = data.map(toTrip);
    setTrips(next);
    writeCopy(userId, next, "trips");
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(
    async (draft: TripDraft) => {
      const { id, ...fields } = draft;
      const query = id ? supabase.from("trips").update(fields).eq("id", id) : supabase.from("trips").insert(fields);
      const data = await must(query.select().single());
      await load();
      return toTrip(data as Trip);
    },
    [load],
  );

  /** Deleting a trip keeps its expenses; they go back to everyday spending. */
  const remove = useCallback(
    async (id: string) => {
      await must(supabase.from("trips").delete().eq("id", id));
      await load();
    },
    [load],
  );

  return { trips, save, remove, reload: load };
}

/** Money in a foreign currency, e.g. "¥1,200" or "THB 450.00". */
export function foreignMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-SG", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}
