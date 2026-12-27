/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Short commit hash, set by CI when building the Docker image. */
  readonly VITE_APP_VERSION?: string;
}
