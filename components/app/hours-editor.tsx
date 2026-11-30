"use client";

import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DAY_NAMES, hhmmToMinutes, minutesToHHMM, WEEK_ORDER } from "@/convex/lib/openingHoursText";
import { cn } from "@/lib/utils";

export type DayForm = { open: boolean; ranges: Array<{ start: string; end: string }> };
export type HoursForm = Record<number, DayForm>;

export const emptyHours = (): HoursForm =>
  Object.fromEntries(WEEK_ORDER.map((d) => [d, { open: false, ranges: [{ start: "11:00", end: "22:00" }] }]));

/** Horário vindo do Google (minutos por dia) para o formulário. */
export function hoursFormFrom(rows: Array<{ day: number; open: number; close: number }>): HoursForm {
  const form = emptyHours();
  const byDay = new Map<number, Array<{ start: string; end: string }>>();
  for (const r of rows) {
    const list = byDay.get(r.day) ?? [];
    if (list.length < 2) list.push({ start: minutesToHHMM(r.open), end: minutesToHHMM(r.close) });
    byDay.set(r.day, list);
  }
  for (const [day, ranges] of byDay) form[day] = { open: true, ranges };
  return form;
}

/** Formulário para o servidor: só dias abertos com horas válidas. Fechar antes de abrir = vira a noite. */
export function hoursPayload(form: HoursForm): Array<{ day: number; open: number; close: number }> {
  const out: Array<{ day: number; open: number; close: number }> = [];
  for (const d of WEEK_ORDER) {
    const day = form[d];
    if (!day?.open) continue;
    for (const r of day.ranges) {
      const open = hhmmToMinutes(r.start);
      const close = hhmmToMinutes(r.end);
      if (open === null || close === null || open === close) continue;
      out.push({ day: d, open, close });
    }
  }
  return out;
}

const label = (d: number) => DAY_NAMES[d].charAt(0).toUpperCase() + DAY_NAMES[d].slice(1);

/** Dias e horas, estruturado: cada dia aberto ou fechado, com até dois turnos (almoço e jantar). */
export function HoursEditor({ value, onChange }: { value: HoursForm; onChange: (next: HoursForm) => void }) {
  const setDay = (d: number, next: DayForm) => onChange({ ...value, [d]: next });
  const firstOpen = WEEK_ORDER.find((d) => value[d]?.open);

  const copyToAll = () => {
    if (firstOpen === undefined) return;
    const source = value[firstOpen];
    onChange(
      Object.fromEntries(WEEK_ORDER.map((d) => [d, value[d].open ? { open: true, ranges: source.ranges.map((r) => ({ ...r })) } : value[d]])),
    );
  };

  return (
    <div className="space-y-2">
      {WEEK_ORDER.map((d) => {
        const day = value[d];
        return (
          <div key={d} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b pb-2 last:border-b-0">
            <span className="w-20 text-sm font-medium">{label(d)}</span>
            <button
              type="button"
              aria-pressed={day.open}
              aria-label={`${label(d)}: ${day.open ? "aberto" : "fechado"}`}
              onClick={() => setDay(d, { ...day, open: !day.open })}
              className={cn(
                "focus-visible:ring-ember/50 min-h-11 rounded-full border px-3 text-xs font-medium outline-none focus-visible:ring-2 md:min-h-8",
                day.open ? "border-basil bg-basil/10 text-basil" : "text-muted-foreground",
              )}
            >
              {day.open ? "Aberto" : "Fechado"}
            </button>
            {day.open && (
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-1">
                {day.ranges.map((r, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input
                      type="time"
                      aria-label={`${label(d)}: abre às`}
                      value={r.start}
                      onChange={(e) => setDay(d, { ...day, ranges: day.ranges.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)) })}
                      className="h-11 w-28 md:h-9"
                    />
                    <span className="text-muted-foreground text-xs">até</span>
                    <Input
                      type="time"
                      aria-label={`${label(d)}: fecha às`}
                      value={r.end}
                      onChange={(e) => setDay(d, { ...day, ranges: day.ranges.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)) })}
                      className="h-11 w-28 md:h-9"
                    />
                    {i === 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-11 md:size-9"
                        aria-label={`Tirar o segundo turno de ${DAY_NAMES[d]}`}
                        onClick={() => setDay(d, { ...day, ranges: day.ranges.slice(0, 1) })}
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                ))}
                {day.ranges.length < 2 && (
                  <button
                    type="button"
                    onClick={() => setDay(d, { ...day, ranges: [...day.ranges, { start: "18:00", end: "23:00" }] })}
                    className="text-ember focus-visible:ring-ember/50 inline-flex min-h-11 items-center gap-1 self-start rounded-md text-xs font-medium outline-none focus-visible:ring-2 md:min-h-8"
                  >
                    <Plus className="size-3.5" aria-hidden="true" /> Abre de novo mais tarde
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {firstOpen !== undefined && (
        <button
          type="button"
          onClick={copyToAll}
          className="text-ember focus-visible:ring-ember/50 inline-flex min-h-11 items-center rounded-md text-xs font-medium outline-none focus-visible:ring-2 md:min-h-8"
        >
          Usar o horário de {DAY_NAMES[firstOpen]} em todos os dias abertos
        </button>
      )}
      <p className="text-muted-foreground text-xs">Se fecha depois da meia-noite, é só pôr a hora (ex.: até 01:00).</p>
    </div>
  );
}
