# BUGEMCO Freebies Request System

Replaces the Google Sheet that branch offices used to request promo freebies.
Branch employees sign in with their Google account and submit a request. The
Ads & Promo team acknowledges and approves it, and tracks freebie stock, all
in one place.

![Mascot](public/mascot.svg)

## What it does

| Who | Can do |
| --- | --- |
| **Branch requester** (any Google account) | On first sign-in, set up a profile (name + branch); the branch fills in every request automatically and is locked on the request form (the database also rejects a request from another branch); it can only be changed under **My profile**. Submit a request: **Request** drop-down (Promo Program → pick the program and its freebies; Freebie → all freebies; Marketing Materials → all marketing materials), name of requester, branch and requested date (required; today or later, past dates are greyed out), quantities, notes. Follow the status of their own requests and see the ✓ Acknowledged mark. |
| **Monitor**: `msmanaran.bugemco@gmail.com` (Marketing Supervisor, Ads & Promo) | Dashboard of all requests with filters and **Export to Excel** (.xlsx list: one row per freebie, plus an Inventory sheet). Tick the **✓ Acknowledged** checkbox. Approve, decline, mark released or **delete** a request. **Activity Log** tab: every request and inventory action with who and when, filters and Excel export; entries can't be edited or deleted. Keep **one shared freebie list** with how many of each are left. **Add freebies or marketing materials** (Dashboard → **+ Add freebie / material**, or the form at the top of **Freebies/Marketing Materials**): choose *Add Freebie*, *Add Marketing Materials* or *Add Promo Program* from the **What would you like to add?** drop-down and the matching fields appear (marketing materials also have a type and size/specs; **Edit types** next to *Type* adds, renames or removes the options in that drop-down). **⬇ Download inventory (Excel)** on the Freebies/Marketing Materials page gives a formatted workbook of all items: *Summary* (totals per category plus items that need restocking), *By Category* (Freebies, then marketing materials grouped by type, with subtotals) and *By Promo Program*. Tick which freebies each promo program offers. Manage promo programs and branches. **Settings → Requester accounts**: delete a requester's account (it is signed out and blocked from the system; past requests are kept) or restore it later. |
| **Super Admin**: `multimediabugemco@gmail.com` | Everything a Monitor can do, plus add or remove more Monitor accounts. |

Stock rules:

- Every freebie has ONE stock count, shared by all promo programs that offer it.
- Submitting a request deducts its quantities from the freebie stock right away. The Monitor and Super Admin see the updated numbers live, plus a pop-up alert for each new request.
- Declining a request puts its freebies back in stock. Reopening it deducts them again.
- Requesters can't ask for more than what's left.
- Deleting a request returns its freebies to stock if it was Pending or Approved; Released requests keep stock as is (already given out).
- Stock at or below 10 is flagged as low (you can change this as `lowStockThreshold` in `public/config.js`).

## Try it now (demo mode)

Until Firebase is connected, the app runs in **demo mode**: sample data, saved
only in your browser. Use the quick buttons on the sign-in screen to switch
between roles.

```bash
cd public
python3 -m http.server 8080
# open http://localhost:8080
```

(It must be served over http; opening `index.html` directly from disk won't work.)

## Go live with Firebase (free tier, about 15 minutes)

1. Go to <https://console.firebase.google.com> and sign in as **multimediabugemco@gmail.com**.
   Click **Add project** and name it, for example `bugemco-freebies`.
2. **Build → Authentication → Get started → Sign-in method → Google → Enable**.
3. **Build → Firestore Database → Create database** (production mode, region `asia-southeast1`).
4. **Project settings (gear icon) → Your apps → Web (`</>`)**: register the app, then copy the
   `firebaseConfig` values into `public/config.js` (the `firebase: { … }` block).
5. Install the Firebase CLI and deploy the site plus the security rules:

   ```bash
   npm install -g firebase-tools
   firebase login                 # as multimediabugemco@gmail.com
   firebase use --add             # pick the project you created
   firebase deploy                # hosting + firestore rules
   ```

6. Share the URL it prints (`https://<project>.web.app`) with the branch offices.
7. Sign in as the Monitor or Super Admin and set things up:
   - **Settings**: add all branch names.
   - **Freebies/Marketing Materials**: add each promo program, its freebies and how many are left.

### Changing admin accounts

Each admin email is listed in **two** places, and they must match:

- `public/config.js` (`superAdmins`, `monitors`) controls what the screens show.
- `firestore.rules` (`isSuperAdmin`, `isStaff`) is what actually protects the data.

After editing either file, run `firebase deploy`. To add more Monitors without
redeploying, the Super Admin can use **Settings → Staff accounts**.

## Files

```
public/
  index.html         page shell
  styles.css         BUGEMCO theme (#006633 green, #ffd800 yellow, #ffffff white)
  mascot.svg         "Bigay" the gift-box mascot (also the favicon)
  config.js          admin emails + Firebase config
  app.js             screens and interactions
  logic.js           approval and stock rules
  export-excel.js    Excel (.xlsx) export layout
  store-firebase.js  Firebase (Google sign-in + Firestore) data store
  store-local.js     demo data store (browser only)
firestore.rules      server-side permissions
firebase.json        hosting config
```
