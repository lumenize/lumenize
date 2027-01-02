/**
 * Studio's client and store, made when the page loads so `main.ts` can hand the store to
 * `@lumenize/ui` before the page renders or connects. A page that is not a scope's host has
 * neither, as before. `App.vue` reads the client from here.
 */
import { createNebulaClient } from "@lumenize/resources/frontend";
import { StudioClient, CHAT_MESSAGE_ONTOLOGY_VERSION } from "@lumenize/nebula/client";
import { leaveTo, pageScope, platformUrl } from "./view-state";

/** What this page does when its own scope is deleted. `App.vue` sets its handler once mounted. */
let hostDeleted: () => void = () => leaveTo(platformUrl("arrival"));
export function setOnHostDeleted(handler: () => void): void {
  hostDeleted = handler;
}

export const nebula = pageScope
  ? createNebulaClient({
      // Studio's own class: it posts to the build thread and uploads pictures.
      Client: StudioClient,
      ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      // The factory reads this handler only when it makes the client, so it calls the one set now.
      onHostDeleted: () => hostDeleted(),
    })
  : null;
