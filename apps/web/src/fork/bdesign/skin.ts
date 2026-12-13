import bridge from "./bridge.css?raw";
import primitivesExtra from "./primitives-extra.css?raw";
import primitives from "./primitives.css?raw";
import surfaces from "./surfaces.css?raw";
import tokens from "./tokens.generated.css?raw";

export const bdesignSkinCss = [tokens, bridge, primitives, primitivesExtra, surfaces].join("\n");
