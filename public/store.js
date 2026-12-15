// Picks the data store: Firebase when configured, otherwise the in-browser demo.
export async function createStore(config) {
  const fb = config.firebase || {};
  const configured = fb.apiKey && !String(fb.apiKey).startsWith('PASTE');
  if (configured) {
    const { createFirebaseStore } = await import('./store-firebase.js');
    return createFirebaseStore(fb);
  }
  const { createLocalStore } = await import('./store-local.js');
  return createLocalStore(config);
}
