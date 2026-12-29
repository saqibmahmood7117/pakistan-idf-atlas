"use client";

import { useState } from "react";
import { formatDms, parseDms, type Axis } from "../../lib/coordinates";

type Props = {
  label: string;
  axis: Axis;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  id?: string;
};

export default function CoordinateField({ label, axis, value, onChange, disabled, required, id }: Props) {
  const [draft, setDraft] = useState<{ text: string; decimal: string } | null>(null);
  const lat = axis === "latitude";
  const limit = lat ? 90 : 180;
  const sample = lat ? "34 00 54 N" : "71 31 30 E";
  const editing = draft?.decimal === value;
  const invalid = editing && !!draft.text.trim() && !draft.decimal;
  return (
    <div className="coordinate-field">
      <label>{label} (decimal degrees)
        <input id={id} type="number" min={-limit} max={limit} step="any" inputMode="decimal"
          placeholder={lat ? "34.01500" : "71.52500"} value={value} required={required} disabled={disabled}
          onChange={event => { setDraft(null); onChange(event.target.value); }} />
      </label>
      <label>{label} (DMS)
        <input type="text" placeholder={sample} disabled={disabled} aria-invalid={invalid}
          value={editing ? draft.text : formatDms(value, axis)}
          onBlur={() => { if (!invalid) setDraft(null); }}
          onChange={event => {
            const text = event.target.value;
            const decimal = parseDms(text, axis);
            setDraft({ text, decimal });
            onChange(decimal);
          }} />
      </label>
      <small>{invalid ? "Check degrees, minutes and seconds. " : ""}Example: {sample}</small>
    </div>
  );
}
