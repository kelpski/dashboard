import { useState } from 'react';
import { resetDemo } from './install';

/** Thin strip that makes clear this is the self-contained demo, with a reset. */
export function DemoBar() {
  const [busy, setBusy] = useState(false);
  return (
    <div role="note" className="shrink-0 bg-charcoal px-4 py-1.5 text-center text-[12.5px] leading-snug text-ivory">
      <span className="font-semibold text-mint">Demo.</span>{' '}
      <span className="hidden md:inline">Fictional sample data, running entirely in your browser; changes stay on this device. You are signed in as the demo owner (two-factor sign-in is skipped in the demo only). No integrations are connected.</span>
      <span className="md:hidden">Fictional data, stays on this device.</span>{' '}
      <button
        type="button"
        className="font-semibold underline underline-offset-2 disabled:opacity-60"
        disabled={busy}
        onClick={() => {
          if (!confirm('Reset the demo? Your changes on this device will be deleted and the sample data restored.')) return;
          setBusy(true);
          void resetDemo();
        }}
      >
        {busy ? 'Resetting…' : 'Reset demo'}
      </button>
    </div>
  );
}
