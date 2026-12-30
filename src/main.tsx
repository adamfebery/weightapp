import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource/barlow-semi-condensed/latin-400.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import './style.css';
import { refreshPush } from './data/push';
import { store } from './data/store';
import { sync } from './data/sync';
import { App } from './ui/app';
import { toast } from './ui/hooks';

registerSW({ immediate: true });
addEventListener('storage-failed', () => toast("This device couldn't save the change. Check its free space."));

store
  .load()
  .catch(() => toast("Couldn't open the data saved on this device."))
  .finally(() => {
    render(<App />, document.getElementById('app')!);
    sync.start();
    void refreshPush().catch(() => {});
    void navigator.storage?.persist?.();
  });
