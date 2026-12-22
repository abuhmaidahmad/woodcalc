// The version of the Quick Order engine this browser build prices with: the
// hash `npm run build:engine` stamped on the server's bundle of the same code.
// Sent with every send so the server can tell a stale browser tab (the app was
// updated since it loaded) from a real price difference.
import stamp from './engineVersion.json'

export const ENGINE_VERSION = stamp.version
