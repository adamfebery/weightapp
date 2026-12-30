import { useEffect, useState } from 'preact/hooks';
import { ACTIVITY, healthyMinimumLb, minimumKcal, plan, readings } from '../core/body';
import { ukToday } from '../core/dates';
import type { Profile } from '../core/types';
import { saveProfile, saveWeight } from '../data/actions';
import { SyncError } from '../data/github';
import { disablePush, enablePush, pushOn, pushSupported } from '../data/push';
import { store } from '../data/store';
import { savedConnection, sync } from '../data/sync';
import { asText, parseNum, toast, useData, useSyncStatus } from './hooks';
import { Field, Select } from './parts';
import { download } from './trends';

export function Settings() {
  return (
    <main>
      <h1>Settings</h1>
      <ProfileForm />
      <SyncForm />
      <Notifications />
      <section>
        <h2>Your data</h2>
        <button type="button" onClick={() => {
          const all = Object.fromEntries(store.paths().map((p) => [p, store.doc(p)!.records]));
          download(`weightapp-${ukToday()}.json`, JSON.stringify(all, null, 1), 'application/json');
        }}>Download a copy</button>
      </section>
      <footer>
        <p>Product data from <a href="https://world.openfoodfacts.org">Open Food Facts</a>, under the Open Database License.</p>
        <p>UK basics from McCance and Widdowson's Composition of Foods Integrated Dataset 2021, Public Health England, under the Open Government Licence v3.0.</p>
        <p>Build {__BUILD__}</p>
      </footer>
    </main>
  );
}

function ProfileForm() {
  const data = useData();
  const { profile } = data;
  const last = readings(data.weights, data.fitness).at(-1);
  const today = ukToday();
  const year = Number(today.slice(0, 4));
  const [sex, setSex] = useState<Profile['sex']>(profile?.sex ?? 'male');
  const [born, setBorn] = useState(asText(profile?.birthYear));
  const [feet, setFeet] = useState(profile ? asText(Math.floor(profile.heightIn / 12)) : '');
  const [inches, setInches] = useState(profile ? asText(profile.heightIn % 12) : '');
  const [weight, setWeight] = useState(asText(last?.lb));
  const [goal, setGoal] = useState(asText(profile?.goalLb));
  const [activity, setActivity] = useState(profile?.activity ?? 1.375);
  const [rate, setRate] = useState(profile?.rate ?? 2);
  const [target, setTarget] = useState(asText(profile?.targetKcal));
  const [error, setError] = useState('');

  function submit(e: Event) {
    e.preventDefault();
    const birthYear = parseNum(born);
    const heightIn = (parseNum(feet) ?? 0) * 12 + (parseNum(inches) ?? 0);
    const lb = parseNum(weight);
    const goalLb = parseNum(goal);
    if (!birthYear || birthYear < year - 110 || birthYear > year - 18) return setError('Enter your birth year. The target is for adults only.');
    if (heightIn < 48 || heightIn > 90) return setError('Check your height.');
    if (!lb || lb < 60 || lb > 900) return setError('Check your weight in lb.');
    if (goalLb && goalLb < healthyMinimumLb(heightIn)) return setError(`The healthy range for your height starts at ${healthyMinimumLb(heightIn)} lb. Choose a higher goal.`);
    setError('');
    const next = { id: 'profile', sex, birthYear, heightIn, activity, goalLb, rate, targetKcal: 0 };
    const weights = last?.lb === lb ? data.weights : [...data.weights.filter((w) => w.id !== today), { id: today, updated: 0, lb }];
    const p = plan({ ...data, weights, profile: { ...next, updated: 0 } }, today)!;
    // A target typed by hand is kept unless the details behind it changed.
    const typed = parseNum(target);
    const same = profile && ['sex', 'birthYear', 'heightIn', 'activity', 'rate'].every((k) => profile[k as 'sex'] === next[k as 'sex']);
    const custom = typed !== null && (same || (typed !== profile?.targetKcal && profile !== null));
    const kcal = Math.max(custom ? Math.round(typed) : p.target, minimumKcal(sex));
    if (last?.lb !== lb) saveWeight({ id: today, lb });
    saveProfile({ ...next, targetKcal: kcal });
    setTarget(String(kcal));
    toast(`Target set to ${kcal.toLocaleString('en-GB')} kcal a day`);
  }

  const p = plan(data, today);
  return (
    <section>
      <h2>You and your goal</h2>
      <form onSubmit={submit}>
        <div class="pair">
          <Select label="Sex" value={sex} options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} onChange={setSex} />
          <Field label="Birth year" numeric required value={born} onInput={setBorn} />
        </div>
        <div class="pair">
          <Field label="Height" numeric required value={feet} onInput={setFeet} suffix="ft" />
          <Field label="and inches" numeric value={inches} onInput={setInches} suffix="in" />
        </div>
        <div class="pair">
          <Field label="Current weight" numeric required value={weight} onInput={setWeight} suffix="lb" />
          <Field label="Goal weight (optional)" numeric value={goal} onInput={setGoal} suffix="lb" />
        </div>
        <div class="pair">
          <Select label="Activity" value={activity} options={ACTIVITY} onChange={setActivity} />
          <Select label="Loss a week" value={rate} options={[0.5, 1, 1.5, 2].map((v) => ({ value: v, label: `${v} lb` }))} onChange={setRate} />
        </div>
        {profile && <Field label="Daily target" numeric value={target} onInput={setTarget} suffix="kcal" hint={`The lowest the app allows is ${minimumKcal(sex).toLocaleString('en-GB')}.`} />}
        {error && <p class="warning" role="alert">{error}</p>}
        <button class="primary">{profile ? 'Save' : 'Work out my target'}</button>
      </form>
      {p && profile && (
        <p>
          You burn about {p.burn.toLocaleString('en-GB')} kcal a day, {p.burnSource === 'measured' ? 'based on your results' : 'estimated from your details'}.
          {' '}{p.limited
            ? `Losing ${profile.rate} lb a week would mean eating below ${p.minimum.toLocaleString('en-GB')} kcal, so ${p.target.toLocaleString('en-GB')} is suggested, for about ${p.pace} lb a week.`
            : `Eating ${p.target.toLocaleString('en-GB')} should lose about ${p.pace} lb a week.`}
        </p>
      )}
    </section>
  );
}

function SyncForm() {
  useData();
  const status = useSyncStatus();
  const conn = savedConnection();
  const owner = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  const [repo, setRepo] = useState(conn?.repo ?? (owner ? `${owner}/weightapp-data` : ''));
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const waiting = store.dirtyPaths().length;
  const link = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
    name: 'WeightApp sync', description: 'Lets WeightApp save to the private data repository', expires_in: '366', contents: 'write',
  });

  async function connect(e: Event) {
    e.preventDefault();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo.trim())) return setError('Enter the repository as owner/name.');
    setBusy(true);
    setError('');
    try {
      await sync.connect({ repo: repo.trim(), token: token.trim(), branch: 'main' });
      setToken('');
    } catch (err) {
      setError(err instanceof SyncError ? err.message : "Couldn't connect. Try again.");
    }
    setBusy(false);
  }

  return (
    <section>
      <h2>Sync</h2>
      {conn && status.state !== 'off' ? (
        <>
          <p>
            Connected to {conn.repo}.{' '}
            {status.state === 'syncing' ? 'Syncing…'
              : status.state === 'error' ? status.message
              : status.lastSync ? `Last synced at ${new Date(status.lastSync).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.` : ''}
            {waiting > 0 && status.state !== 'syncing' && ' Some changes are waiting to upload.'}
          </p>
          <div class="row">
            <button type="button" onClick={() => void sync.now()} disabled={status.state === 'syncing'}>Sync now</button>
            <button type="button" class="quiet" onClick={() => sync.disconnect()}>Disconnect</button>
          </div>
        </>
      ) : (
        <form onSubmit={connect}>
          <p>Your data is only on this device until you connect your private GitHub repository.</p>
          <ol>
            <li><a href={link} target="_blank" rel="noreferrer">Create an access key on GitHub</a>.</li>
            <li>Under Repository access, choose Only select repositories and pick weightapp-data.</li>
            <li>Generate the key, copy it and paste it here.</li>
          </ol>
          <Field label="Repository" required value={repo} onInput={setRepo} />
          <label class="field"><span>Access key</span><input type="password" required autocomplete="off" value={token} onInput={(e) => setToken(e.currentTarget.value)} /></label>
          <small>For a laptop you only read on, set Contents to Read-only when creating the key.</small>
          {error && <p class="warning" role="alert">{error}</p>}
          <button class="primary" disabled={busy || !token.trim()}>{busy ? 'Connecting…' : 'Connect'}</button>
        </form>
      )}
      <WipeButton />
    </section>
  );
}

function WipeButton() {
  const [sure, setSure] = useState(false);
  if (store.paths().length === 0) return null;
  const unsaved = store.dirtyPaths().length > 0;
  if (!sure) return <button type="button" class="quiet danger" onClick={() => setSure(true)}>Remove data from this device</button>;
  return (
    <div class="warning">
      <p>{unsaved ? "Some data hasn't been synced and will be lost for good." : 'Your synced data stays on GitHub.'}</p>
      <div class="row">
        <button type="button" onClick={async () => { sync.disconnect(); await store.wipe(); setSure(false); toast('Removed data from this device'); }}>Remove data</button>
        <button type="button" class="quiet" onClick={() => setSure(false)}>Keep it</button>
      </div>
    </div>
  );
}

function Notifications() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  useEffect(() => void pushOn().then(setOn), []);
  if (!pushSupported()) return null;
  return (
    <section>
      <h2>Notifications</h2>
      <p>{on ? 'Summaries are sent to this device.' : 'Get your morning summary as a notification.'}</p>
      {error && <p class="warning" role="alert">{error}</p>}
      <button type="button" disabled={on === null} onClick={async () => {
        try {
          if (on) await disablePush();
          else setError((await enablePush()) ?? '');
        } catch {
          setError("Couldn't change notifications. Try again.");
        }
        setOn(await pushOn());
      }}>{on ? 'Turn off' : 'Turn on'}</button>
    </section>
  );
}
