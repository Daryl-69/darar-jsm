// Agent / engineer panel: the evidence behind a review, and the decision that goes back to residents.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { BarChart, Button, DynamicTable, Heading, LineChart, Lozenge, SectionMessage, Select, Stack, Text, TextArea } from '@forge/react';
import { invoke } from '@forge/bridge';

function App() {
  const [d, setD] = useState(null);
  const [decision, setDecision] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const load = () => invoke('evidence').then(setD);
  useEffect(() => { load(); }, []);

  if (!d) return <Text>Loading…</Text>;
  if (!d.found) return <Text>No Darar gauge is linked to this work item.</Text>;

  const send = async () => {
    setBusy(true);
    try {
      const r = await invoke('decide', { decision: decision.value, note });
      setMsg(`Decision sent to ${r.told} request(s). Review closed.`);
      await load();
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  const options = Object.entries(d.decisions).map(([value, label]) => ({ value, label }));
  return (
    <Stack space="space.200">
      <Heading size="small">{d.label} · {d.place}{d.element ? ` (${d.element})` : ''}</Heading>
      <Stack space="space.050">
        <Lozenge appearance={d.level === 'urgent' ? 'removed' : d.level === 'review' ? 'moved' : 'default'}>{d.action}</Lozenge>
        <Text>Why: {d.rule}</Text>
        {d.unconfirmed && <Text>Unconfirmed: one reading crossed the urgent line. Check the photo and ask for a confirming reading.</Text>}
        <Lozenge appearance={d.calibrated ? 'success' : 'default'}>{d.calibrated ? 'Calibrated' : 'Uncalibrated defaults'}</Lozenge>
        <Text>{d.thresholds}</Text>
        {d.sample && <Text>Sample building: readings are sample data; rainfall is real Open-Meteo data.</Text>}
      </Stack>
      {d.chart.length > 2 && <LineChart data={d.chart} xAccessor="date" yAccessor="mm" colorAccessor="series" height={240} title="Opening and slip since baseline (mm)" />}
      {d.rainBars.length > 0 && <BarChart data={d.rainBars} xAccessor="day" yAccessor="mm" height={180} title="Rain days of 20 mm or more (Open-Meteo)" />}
      {d.rainUnavailable && <Text>Rainfall data was unavailable.</Text>}
      <DynamicTable
        head={{ cells: ['Observed', 'Opening (mm)', 'Slip (mm)', 'Source', 'Request'].map((c) => ({ key: c, content: c })) }}
        rows={d.readings.map((r, i) => ({ key: String(i), cells: [r.date, r.x, r.y, r.source, r.key].map((c, j) => ({ key: String(j), content: String(c) })) }))}
      />
      {d.decision && <SectionMessage appearance="information" title="Last decision"><Text>{d.decisions[d.decision.decision]} — {d.decision.by}</Text>{d.decision.note && <Text>{d.decision.note}</Text>}</SectionMessage>}
      {d.canDecide && (
        <Stack space="space.100">
          <Heading size="xsmall">Engineer's decision (sent to every reporter of this gauge)</Heading>
          <Select options={options} value={decision} onChange={setDecision} placeholder="Choose a decision" />
          <TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for residents, e.g. Prop the lintel. Readings every 3 days until 14 March." />
          <Button appearance="primary" isDisabled={!decision || busy} onClick={send}>Send decision and close review</Button>
        </Stack>
      )}
      {msg && <Text>{msg}</Text>}
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
