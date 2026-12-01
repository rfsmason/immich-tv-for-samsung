// The permissions of the API key the service creates for a TV: the app's
// read-only list in the project README ("Required API key permissions").
// A test keeps the two in step.
export const tvApiKeyPermissions = [
  "asset.read",
  "asset.view",
  "album.read",
  "person.read",
  "memory.read",
  "memory.statistics",
  "face.read",
  "user.read"
] as const;
