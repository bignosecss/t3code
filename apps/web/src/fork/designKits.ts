import { BDESIGN_THEME_ID } from "@t3tools/shared/themePalettes";
import { bdesignSkinCss } from "./bdesign/skin";

export type DesignKitId = "default" | "bdesign";

export interface DesignKitDescriptor {
  readonly id: DesignKitId;
  /**
   * Applied through the theme engine's adopted stylesheet, so switching themes
   * removes it wholesale. A kit may also ship component adapters later; those
   * belong behind the same descriptor rather than in feature components.
   */
  readonly skinCss?: string;
}

const DEFAULT_KIT: DesignKitDescriptor = { id: "default" };
const BDESIGN_KIT: DesignKitDescriptor = { id: "bdesign", skinCss: bdesignSkinCss };

const KIT_BY_THEME: Readonly<Record<string, DesignKitId>> = {
  [BDESIGN_THEME_ID]: "bdesign",
};

export function designKitForTheme(themeId: string | undefined): DesignKitDescriptor {
  return themeId !== undefined && KIT_BY_THEME[themeId] === "bdesign" ? BDESIGN_KIT : DEFAULT_KIT;
}

export function skinCssForTheme(themeId: string | undefined): string | undefined {
  return designKitForTheme(themeId).skinCss;
}
