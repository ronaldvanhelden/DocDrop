import { useRegisterSW } from 'virtual:pwa-register/react';

/** "New version available" prompt — never silently reloads while someone is typing. */
export function UpdateToast() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;
  return (
    <div className="toast-stack toast-update">
      <div className="toast" role="status">
        A new version of DocDrop is available.
        <button onClick={() => void updateServiceWorker(true)}>Reload</button>
        <button onClick={() => setNeedRefresh(false)}>Later</button>
      </div>
    </div>
  );
}
