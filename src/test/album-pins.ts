import { createAlbumPins } from "../app/album-pins";
import { createLocalAlbumPinStore } from "../storage/album-pin-store";

// Pinned albums for one account, kept in memory, for screen tests.
export function testAlbumPins(
  initial: string[] = [],
  options: { identify?: boolean; scope?: string } = {}
) {
  const values: Record<string, string> = {};
  const storage = {
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, value: string) => {
      values[key] = value;
    }
  };
  const store = createLocalAlbumPinStore(storage);
  const scope = options.scope ?? "account";
  const connection = { apiKey: "key", serverUrl: "https://photos.example" };

  if (initial.length > 0) {
    store.save(scope, initial);
  }

  const pins = createAlbumPins({
    connections: { load: () => connection, save() {} },
    identity: {
      scope: async () => {
        if (options.identify === false) {
          throw new Error("No user");
        }
        return scope;
      }
    },
    store
  });

  return { pinned: () => store.load(scope), pins, scope, store };
}
