// Portal panel on the resident's request: facts about their gauge and the engineer's decision.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { LineChart, Lozenge, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

function App() {
  const [v, setV] = useState(null);
  useEffect(() => {
    let tries = 0;
    const load = () => invoke('verdict').then((r) => {
      if ((r.status === 'already' || r.status === 'processing') && tries++ < 3) setTimeout(load, 3000);
      setV(r);
    });
    load();
  }, []);

  if (!v) return <Spinner label="Checking the reading" />;
  if (v.status === 'ignored') return null;
  if (v.status !== 'scored') return <Text>{v.reply ?? 'Your reading is being checked. Refresh in a minute.'}</Text>;
  return (
    <Stack space="space.150">
      <Text>{v.label} · {v.place}</Text>
      <Lozenge appearance={v.action === 'Urgent review' ? 'removed' : v.action === 'Engineer review' ? 'moved' : 'default'}>{v.action}</Lozenge>
      {v.decision && (
        <SectionMessage appearance="information" title="Engineer's decision">
          <Text>{v.decision}.</Text>
          {v.decisionNote && <Text>{v.decisionNote}</Text>}
          <Text>Reviewed by {v.decisionBy}.</Text>
        </SectionMessage>
      )}
      {v.reply.split('\n').map((line, i) => <Text key={i}>{line}</Text>)}
      {v.chart.length > 2 && <LineChart data={v.chart} xAccessor="date" yAccessor="mm" colorAccessor="series" height={220} title="This gauge, last readings" />}
      <Text>Weather data by Open-Meteo.com</Text>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
