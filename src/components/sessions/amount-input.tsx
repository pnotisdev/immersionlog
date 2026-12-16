"use client";

import { UNITS, type Unit } from "@/db/schema";
import { useT } from "@/lib/i18n/client";
import { UNIT_LABELS } from "@/lib/media";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const NONE = "__none__";

/** "How much" in native units: 3 episodes, 45 pages, 12000 characters. Optional. */
export function AmountInput({
  amount,
  unit,
  onChange,
  idPrefix = "amount",
}: {
  amount: string;
  unit: Unit | null;
  onChange: (v: { amount: string; unit: Unit | null }) => void;
  idPrefix?: string;
}) {
  const t = useT();
  const items: Record<string, string> = { [NONE]: t("no unit"), ...Object.fromEntries(UNITS.map((u) => [u, t(UNIT_LABELS[u])])) };
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={`${idPrefix}-value`}>{t("Amount (optional)")}</Label>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
        <Input
          id={`${idPrefix}-value`}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          placeholder="0"
          value={amount}
          onChange={(e) => onChange({ amount: e.target.value, unit })}
        />
        <Select items={items} value={unit ?? NONE} onValueChange={(v) => onChange({ amount, unit: v === NONE ? null : (v as Unit) })}>
          <SelectTrigger aria-label={t("Unit")} className="w-full">
            <SelectValue placeholder={t("Unit")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{t("no unit")}</SelectItem>
            {UNITS.map((u) => (
              <SelectItem key={u} value={u}>
                {t(UNIT_LABELS[u])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
