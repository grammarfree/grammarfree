import { useEffect, useState } from 'preact/hooks';
import { store } from '../store';
import { Card, PillNote } from './Card';
import { Corner } from './Corner';
import { Marks } from './Marks';
import { Panel } from './Panel';
import { Toolbar } from './Toolbar';

export function App() {
  const [, setTick] = useState(0);
  useEffect(() => store.subscribe(() => setTick((n) => n + 1)), []);
  const s = store.session;
  return (
    <>
      {s && <Marks />}
      {/* A fresh buddy for each field, and none while no spot is clear, so neither glides nor peels from before. */}
      {s && store.buddy && store.settings.showBuddy && (store.focused || store.panel.open) && <Corner key={s} />}
      {s && store.card && <Card key={store.card.id} id={store.card.id} />}
      {s && store.toolbar && <Toolbar />}
      {store.panel.open && <Panel />}
      {/* Last, so a notice about something done in the assistant shows over it. */}
      {store.pill && <PillNote />}
    </>
  );
}
