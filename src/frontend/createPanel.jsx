// Portal form panel: the resident reads the gauge here. Values are saved with the request (view.submit).
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Checkbox, Label, SectionMessage, Select, Stack, Text, Textfield, useProductContext } from '@forge/react';
import { invoke, view } from '@forge/bridge';

const NUM = /^\s*[+-]?\d+([.,]\d+)?\s*(mm)?\s*$/i;

function App() {
  const context = useProductContext();
  const [data, setData] = useState(null);
  const [gauge, setGauge] = useState('');
  const [opening, setOpening] = useState('');
  const [slip, setSlip] = useState('0');
  const [danger, setDanger] = useState([]);

  useEffect(() => { invoke('gauges').then(setData); }, []);
  useEffect(() => {
    const loc = context?.extension?.location;
    if (!loc) return;
    try { const g = new URL(loc).searchParams.get('gauge'); if (g) setGauge(g.toUpperCase()); } catch { /* not a URL */ }
  }, [context]);
  const typeId = context?.extension?.request?.typeId ?? context?.extension?.requestType?.id;
  const isGaugeType = Boolean(data?.requestTypeId && typeId && String(typeId) === String(data.requestTypeId));
  const otherType = Boolean(data?.requestTypeId && typeId && !isGaugeType);
  useEffect(() => {
    const touched = Boolean(gauge || opening.trim() || danger.length);
    // An untouched panel must never block another request type's form.
    const isValid = danger.length > 0 || (Boolean(gauge) && NUM.test(opening) && NUM.test(slip)) || (!touched && !isGaugeType);
    view.submit({ fields: touched ? [{ key: 'gauge', value: gauge }, { key: 'opening', value: opening }, { key: 'slip', value: slip }, { key: 'danger', value: danger }] : [], isValid });
  }, [gauge, opening, slip, danger, isGaugeType]);

  if (!data) return <Text>Loading gauges…</Text>;
  if (otherType) return null;

  const options = data.gauges.map((g) => ({ label: `${g.label} · ${g.place}`, value: g.label }));
  const toggle = (k) => setDanger((d) => (d.includes(k) ? d.filter((x) => x !== k) : [...d, k]));
  return (
    <Stack space="space.200">
      <SectionMessage appearance="warning" title="Report danger now">
        <Text>Tick anything you can see right now. It goes to the engineer and the facilities team straight away.</Text>
        {Object.entries(data.danger).map(([k, label]) => (
          <Checkbox key={k} value={k} label={label} isChecked={danger.includes(k)} onChange={() => toggle(k)} />
        ))}
      </SectionMessage>
      <Stack space="space.050">
        <Label labelFor="gauge">Gauge (printed on the sticker)</Label>
        <Select inputId="gauge" options={options} value={options.find((o) => o.value === gauge) ?? null} onChange={(o) => setGauge(o?.value ?? '')} placeholder="Pick the gauge" />
      </Stack>
      <Text>Read where the red crosshair sits on the grid. Across the crack is opening (+ wider, − narrower). Along the crack is slip.</Text>
      <Stack space="space.050">
        <Label labelFor="opening">Opening (mm)</Label>
        <Textfield id="opening" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="for example 1.5" />
      </Stack>
      <Stack space="space.050">
        <Label labelFor="slip">Slip (mm)</Label>
        <Textfield id="slip" value={slip} onChange={(e) => setSlip(e.target.value)} placeholder="0.0" />
      </Stack>
      <Text>Please attach a photo of the gauge so the engineer can check the reading.</Text>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
