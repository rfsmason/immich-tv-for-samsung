import type { AppSettings } from "../domain/app-settings";
import { defaultAppSettings, normalizeAppSettings } from "../domain/app-settings";
import { AppError } from "../errors/app-error";
import type { KeyValueStorage } from "./connection-settings-store";
import {
  keepUnknownFields,
  readStoredObject,
  readStoredVersion,
  writeStoredValue
} from "./stored-value";

export type AppSettingsStore = {
  load(): AppSettings;
  save(settings: AppSettings): AppSettings;
};

const storageKey = "immich-tv.app-settings";

// The stored shape's version. Settings saved before versioning (version 0)
// differ only by missing settings, which normalising fills with defaults. A
// change that cannot be read that way bumps the version and adds a step to
// migrateStoredAppSettings.
export const appSettingsSchemaVersion = 7;

type StoredAppSettings = Partial<AppSettings> & { schemaVersion?: number };

export function createLocalAppSettingsStore(storage: KeyValueStorage): AppSettingsStore {
  return {
    load() {
      const raw = storage.getItem(storageKey);

      if (!raw) {
        return defaultAppSettings;
      }

      try {
        return normalizeAppSettings(migrateStoredAppSettings(JSON.parse(raw) as StoredAppSettings));
      } catch {
        return defaultAppSettings;
      }
    },
    save(settings) {
      const normalized = normalizeAppSettings(settings);
      const previous = readStoredObject(storage, storageKey);
      // Settings a newer release saved are kept, with its version, so going
      // back to this release and forward again loses nothing (ADR 0025).
      const stored = keepUnknownFields(previous, {
        ...normalized,
        schemaVersion: Math.max(
          appSettingsSchemaVersion,
          readStoredVersion(previous, "schemaVersion")
        )
      });

      if (!writeStoredValue(storage, storageKey, stored)) {
        throw new AppError("storage", "The TV refused to save the settings.");
      }

      return normalized;
    }
  };
}

function migrateStoredAppSettings(stored: StoredAppSettings): Partial<AppSettings> {
  const settings: StoredAppSettings = { ...stored };

  // Version 0 to 1 added settings only; nothing to convert.
  // Version 1 to 2 added ambient mode's settings (ADR 0019); a stored file
  // without them takes the defaults, so there is nothing to convert either.
  // Version 2 to 3 added High contrast (ADR 0020), off when missing.
  // Version 3 to 4 added Hide playback buttons; before it the buttons hid
  // after 4 seconds, which isn't an option, so a missing value takes the
  // 5-second default.
  // Version 4 to 5 added the supporter toggle (ADR 0021), off when missing.
  // Version 5 to 6 added the OLED keep-awake (ADR 0023), off when missing.
  // Version 6 to 7 added the Albums screen's sort order, Newest photos
  // when missing.
  delete settings.schemaVersion;

  return settings;
}
