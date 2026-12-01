# 0025 - Stored Data and Its Versions

## Context

The app keeps everything it saves in the TV's `localStorage`: the accounts and connection, the app settings, Recently Viewed and the install preset's fingerprint. Milestone 20 asks for settings schema migration and versioning, and for privacy documentation.

Before this, each store handled its format on its own:

- App settings had a `schemaVersion` with documented upgrade steps (version 6 at the time).
- The connection had no version.
- Viewing history checked for its own version 1, and replaced anything else.
- Nothing listed every key the app used, so there was no way to clear them all.

Three failure modes were not handled:

- **Going back a release.** A TV moved back to an older release, then forward again, lost settings, because the older release rewrote the stored value without the fields it didn't know. Viewing history in a newer format was replaced outright.
- **A refused save.** `localStorage.setItem` throws when the TV's storage is full. Settings' Save then failed with a message about Immich.
- **Starting again.** The only way to clear everything was to uninstall the app.

## Decision

- **One list of keys.** `src/storage/stored-value.ts` names every key in `storageKeys`. A test fails if the app's code uses an `immich-tv.` key that isn't listed there, or the README doesn't document it.
- **Every stored value has a version,** except `immich-tv.connection`. Its format is frozen: since accounts (#17) it is only a copy of the account in use, written so an older release keeps working.
- **A new version only when old data must be converted.** A new setting that has a sensible default when it's missing doesn't need one, since normalising fills it in. A change that can't be read that way raises the version and adds an upgrade step beside the existing ones.
- **What a newer release saved is kept.** When a release reads a version newer than it knows:
  - **App settings and accounts:** it reads the fields it understands. When it writes, it keeps the fields it doesn't know (each account's too) and the newer version number, so it never lowers the version.
  - **Viewing history:** it reads as empty and isn't written over, since its entries can't be merged field by field. The newer release finds it again.
- **A refused save is reported.** Stores write through `writeStoredValue`, which returns false instead of throwing. Saving the app settings or a connection then throws an `AppError` of kind `storage`, so Settings shows "Couldn't save on this TV. Its storage may be full." instead of "Settings saved.". Other writes (switching account, Recently Viewed) carry on, as before.
- **Reset this TV.** Settings › Accounts › Reset this TV clears every listed key after a second OK, then reloads the app, which starts as if just installed. An installer's connection details are applied again on that start, since their fingerprint is cleared too.

## Consequences

- Adding something to `localStorage` means adding its key to `storageKeys` and the README's table; the test catches either being missed.
- A newer release's data survives a trip back to an older one, apart from Recently Viewed, which the older release shows as empty in the meantime.
- `KeyValueStorage` gains an optional `removeItem`. Without it (some test doubles), Reset this TV writes empty values, which read as nothing.
