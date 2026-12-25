/// <reference types="vite/client" />

/** The app version from package.json, set by vite.config.ts */
declare const __APP_VERSION__: string;
/** public/audio/CREDITS.md as text, set by the credits-md plugin in vite.config.ts */
declare module 'virtual:credits-md' {
  const text: string;
  export default text;
}
