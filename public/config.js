// ---------------------------------------------------------------------------
// BUGEMCO Freebies Request System — configuration
// ---------------------------------------------------------------------------
// Roles shown in the app. The SAME emails must also be listed in
// firestore.rules (the rules are what actually protect the data).
export const CONFIG = {
  // Full control: everything below + manage staff accounts.
  superAdmins: ['multimediabugemco@gmail.com'],

  // Monitors the system: acknowledge / approve requests, update freebie stock,
  // manage promo programs and branches.
  monitors: ['msmanaran.bugemco@gmail.com'],

  // Stock at or below this number is highlighted as "low".
  lowStockThreshold: 10,

  // Paste your Firebase web-app config here (Firebase console → Project
  // settings → Your apps → SDK setup and configuration → Config).
  // While apiKey still starts with "PASTE", the app runs in DEMO MODE and
  // stores data only in this browser.
  firebase: {
    apiKey: 'AIzaSyACNmrzzyKUhS34irekOhgdDxAk3yZcVxM',
    authDomain: 'bugemco-freebies.firebaseapp.com',
    projectId: 'bugemco-freebies',
    storageBucket: 'bugemco-freebies.firebasestorage.app',
    messagingSenderId: '5758555314',
    appId: '1:5758555314:web:caf08d8ae8c021c7ff25ab',
  },
};
