import { bootCharacterShell } from "./main.ts";
import { showArtReference } from "./reference-view.ts";

const model = new URLSearchParams(location.search).get("sharedModel");
if (model === "v1" || model === "v2") void bootCharacterShell();
else showArtReference();
