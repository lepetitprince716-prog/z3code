import { defineConfig } from "@effect/graphql-generator/Config";

// `schema/expo.graphql` is a committed copy of api.expo.dev's schema. The Expo Simulators
// operations are the ones eas-cli's `simulator:*` commands send; Expo does not document them.
export default defineConfig({
  schema: "./schema/expo.graphql",
  documents: ["src/device/**/*.graphql"],
});
