/// <reference types="expo/types" />

declare namespace NodeJS {
  interface ProcessEnv {
    /** Base URL of the SAMAY API (without the /v1 prefix). */
    EXPO_PUBLIC_API_URL?: string;
  }
}
