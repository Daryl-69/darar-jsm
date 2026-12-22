// Darar page for the facilities team: what needs action first, the gauges, and setup.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, DynamicTable, Heading, Inline, Label, Link, Lozenge, SectionMessage, Select, Stack, Tab, TabList, TabPanel, Tabs, Text, Textfield, useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const tone = (level) => ({ urgent: 'removed', review: 'moved', watch: 'inprogress' }[level] ?? 'default');
const field = (label, value, set, placeholder) => (
  <Stack space="space.050">
    <Label labelFor={label}>{label}</Label>
    <Textfield id={label} value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} />
  </Stack>
);

function Attention({ a, run, busy, site }) {
  if (!a.rows.length) {
    return (
      <Stack space="space.200">
        <Heading size="medium">No gauges yet</Heading>
        <Text>Load a sample building to see Darar work on real Jira data: four gauges with a logbook since 1 Jun 2026 and real Mumbai rainfall.</Text>
        <Button appearance="primary" isDisabled={busy} onClick={() => run('sample.load')}>Load sample building</Button>
      </Stack>
    );
  }
  const tryIt = a.rows.find((r) => r.label === a.tryIt.gauge);
  return (
    <Stack space="space.200">
      {a.building && <Text>{a.building.name}</Text>}
      {!a.configured && <SectionMessage appearance="warning" title="Finish setup"><Text>Pick the service project and the "Gauge reading" request type in Settings, so residents can send readings.</Text></SectionMessage>}
      <Heading size="small">Needs attention</Heading>
      {a.needs.length === 0 && <Text>Nothing needs action today.</Text>}
      {a.needs.map((r) => (
        <Stack key={r.label} space="space.050">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={tone(r.level)}>{r.overdueDays > 0 && r.level !== 'review' && r.level !== 'urgent' ? 'Reading overdue' : r.action}</Lozenge>
            <Text>{r.label} · {r.place}</Text>
            {r.reviewKey && <Link href={`${site}/browse/${r.reviewKey}`}>{r.reviewKey}</Link>}
          </Inline>
          <Text>{r.overdueDays > 0 ? `Reading ${r.overdueDays} day(s) overdue. ` : ''}{r.rule}.{r.unconfirmed ? ' Unconfirmed: check the photo.' : ''}</Text>
        </Stack>
      ))}
      <Text>{a.onSchedule} gauge(s) read on schedule, no action needed.</Text>
      {a.lastDaily && (
        <Text>
          Last daily check: {a.lastDaily.reminders.length} reminder(s) sent; heavy rain forecast:{' '}
          {typeof a.lastDaily.forecast === 'object' && a.lastDaily.forecast ? `${a.lastDaily.forecast.mm} mm on ${a.lastDaily.forecast.day}` : a.lastDaily.forecast}.
        </Text>
      )}
      <Inline space="space.100">
        <Button isDisabled={busy} onClick={() => run('daily.run')}>Run daily check now</Button>
        <Button isDisabled={busy} onClick={() => run('sample.load')}>Reload sample building</Button>
      </Inline>
      {tryIt && (
        <SectionMessage appearance="information" title="Try it">
          <Text>Send a reading for {a.tryIt.gauge}: opening {a.tryIt.opening}, slip {a.tryIt.slip}. It confirms the last logbook reading, so an engineer review opens.</Text>
          {tryIt.qr ? <Link href={`${site}${tryIt.qr}`} openNewTab>Open the portal form for {a.tryIt.gauge}</Link> : <Text>Finish setup first.</Text>}
        </SectionMessage>
      )}
    </Stack>
  );
}

function Gauges({ a, reload, site }) {
  const [f, setF] = useState({ label: '', place: '', element: '', baseX: '0', baseY: '0', engineer: '', reviewChange: '', urgentChange: '' });
  const [msg, setMsg] = useState(null);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    try { await invoke('gauge.save', f); setMsg(`Saved ${f.label.toUpperCase()}.`); await reload(); } catch (e) { setMsg(e.message); }
  };
  return (
    <Stack space="space.200">
      <DynamicTable
        head={{ cells: ['Gauge', 'Place', 'Element', 'Next step', 'Last reading', 'Next due', 'Thresholds', 'Portal link'].map((c) => ({ key: c, content: c })) }}
        rows={a.rows.map((r) => ({
          key: r.label,
          cells: [
            r.label, r.place, r.element, <Lozenge appearance={tone(r.level)}>{r.action}</Lozenge>, r.lastReading, r.nextDue,
            r.calibrated ? 'Set by engineer' : 'Uncalibrated defaults', r.qr ? <Link href={`${site}${r.qr}`} openNewTab>QR link</Link> : '-',
          ].map((content, i) => ({ key: String(i), content })),
        }))}
      />
      <Heading size="small">Add a gauge, or set an engineer's thresholds</Heading>
      <Text>Use the label printed on the sticker. Thresholds are optional; without them the uncalibrated defaults apply and escalations go to the engineer only.</Text>
      {field('Label', f.label, set('label'), 'G-15')}
      {field('Place', f.place, set('place'), 'Tower A stairwell, 2nd floor')}
      {field('Element', f.element, set('element'), 'column, beam, load-bearing wall, infill, slab')}
      {field('Baseline opening (mm)', f.baseX, set('baseX'), '0')}
      {field('Baseline slip (mm)', f.baseY, set('baseY'), '0')}
      {field('Engineer who set the thresholds', f.engineer, set('engineer'), 'Name, registration number')}
      {field('Engineer review at change of (mm)', f.reviewChange, set('reviewChange'), '1.0')}
      {field('Urgent review at change of (mm)', f.urgentChange, set('urgentChange'), '2.0')}
      <Button appearance="primary" onClick={save}>Save gauge</Button>
      {msg && <Text>{msg}</Text>}
    </Stack>
  );
}

function Settings({ reload, run, busy }) {
  const [s, setS] = useState(null);
  const [b, setB] = useState({ name: '', lat: '', lon: '', emergencyNumber: '112' });
  const [msg, setMsg] = useState(null);
  const load = () => invoke('settings.get').then((r) => {
    setS(r);
    const x = r.settings;
    setB({ name: x.building?.name ?? '', lat: String(x.building?.lat ?? ''), lon: String(x.building?.lon ?? ''), emergencyNumber: x.emergencyNumber ?? '112' });
  });
  useEffect(() => { load(); }, []);
  if (!s) return <Text>Loading…</Text>;
  const save = async (payload) => {
    try { await invoke('settings.save', payload); setMsg('Saved.'); await load(); await reload(); } catch (e) { setMsg(e.message); }
  };
  const desks = s.desks.map((d) => ({ label: `${d.projectName} (${d.projectKey})`, value: d.id }));
  const types = s.types.map((t) => ({ label: t.name, value: t.id }));
  return (
    <Stack space="space.200">
      <Stack space="space.050">
        <Label labelFor="desk">Service project (a Facilities service project works well)</Label>
        <Select inputId="desk" options={desks} value={desks.find((d) => d.value === s.settings.deskId) ?? null} onChange={(o) => save({ deskId: o.value })} />
      </Stack>
      <Stack space="space.050">
        <Label labelFor="rt">Request type residents use to send readings</Label>
        <Select inputId="rt" options={types} value={types.find((t) => t.value === s.settings.requestTypeId) ?? null} onChange={(o) => save({ requestTypeId: o.value })} />
        <Button isDisabled={!s.settings.deskId} onClick={async () => { try { await invoke('requestType.create'); setMsg('Created "Gauge reading". Add it to a portal group in Project settings > Request types.'); await load(); } catch (e) { setMsg(e.message); } }}>Create "Gauge reading" request type</Button>
      </Stack>
      <Heading size="small">Building</Heading>
      {field('Name', b.name, (v) => setB({ ...b, name: v }), 'Tower B, Andheri')}
      {field('Latitude', b.lat, (v) => setB({ ...b, lat: v }), '19.08')}
      {field('Longitude', b.lon, (v) => setB({ ...b, lon: v }), '72.88')}
      {field('Emergency number shown to residents', b.emergencyNumber, (v) => setB({ ...b, emergencyNumber: v }), '112')}
      <Button appearance="primary" onClick={() => save(b)}>Save building</Button>
      <Text>Only the building's latitude and longitude (2 decimals) are sent to Open-Meteo for rainfall. Weather data by Open-Meteo.com.</Text>
      <Inline space="space.100">
        <Button isDisabled={busy} onClick={() => run('sample.load')}>Load sample building</Button>
        <Button isDisabled={busy} onClick={() => run('daily.run')}>Run daily check now</Button>
      </Inline>
      {msg && <Text>{msg}</Text>}
    </Stack>
  );
}

function App() {
  const [a, setA] = useState(null);
  const site = useProductContext()?.siteUrl ?? '';
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const reload = () => invoke('attention').then(setA);
  useEffect(() => { reload(); }, []);
  const run = async (name) => {
    setBusy(true); setMsg(null);
    try {
      const r = await invoke(name);
      if (name === 'sample.load') setMsg(`Sample building loaded: ${r.gauges} gauges.${r.found.map((f) => ` ${f.label} had already crossed the review line on ${f.since}; review ${f.reviewKey} opened.`).join('')}${r.rainUnavailable ? ' Rainfall data was unavailable.' : ''}`);
      if (name === 'daily.run') setMsg(`Daily check done: ${r.reminders.length} reminder(s); heavy rain forecast: ${typeof r.forecast === 'object' && r.forecast ? `${r.forecast.mm} mm on ${r.forecast.day}` : r.forecast}.`);
      await reload();
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  if (!a) return <Text>Loading…</Text>;
  return (
    <Stack space="space.200">
      <Heading size="large">Darar: crack monitoring</Heading>
      {msg && <SectionMessage appearance="information"><Text>{msg}</Text></SectionMessage>}
      <Tabs id="darar-tabs">
        <TabList>
          <Tab>Needs attention</Tab>
          <Tab>Gauges</Tab>
          <Tab>Settings</Tab>
        </TabList>
        <TabPanel><Attention a={a} run={run} busy={busy} site={site} /></TabPanel>
        <TabPanel><Gauges a={a} reload={reload} site={site} /></TabPanel>
        <TabPanel><Settings reload={reload} run={run} busy={busy} /></TabPanel>
      </Tabs>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
