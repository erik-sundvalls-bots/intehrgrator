/**
 * Render openEHR Conversion Test Run outputs into compact ZipEHR variants
 * (`zipehr.html5.short` + `zipehr-html5-quiet-structure.css` by default) (#372).
 */
import {
  buildZipehrPreviewDocument,
  composeQuietStructureCss,
  convertObjectDirect,
  convertObjectEhrtslib,
  ensureLetterCodeMapLoaded,
  loadSymbolMap,
  serializeCanonicalToXhtml,
  serializeToHtml5Variant,
  serializeZipehrPlainToJson,
  serializeZipehrPlainToYaml,
  ZIP_QUIET_STRUCTURE_CSS,
  type ZipehrVariant,
} from "ehrtslib/serialization/zipehr/mod.ts";
import type { OpenEhrFlatDialect } from "../../types/mod.ts";
import type { TargetDefinition } from "../target/mod.ts";
import { zipehrCssFiles } from "../zipehr_css_embed.ts";
import { canonicalOpenEhrFromTestOutput } from "./template_validation.ts";

export const ZIP_DEFAULT_VARIANT: ZipehrVariant = "zipehr.html5.short";
export const ZIP_QUIET_CSS = ZIP_QUIET_STRUCTURE_CSS;
export const ZIP_CSS_DEFAULT = "default";
export const ZIP_CSS_NONE = "none";

export type ZipehrStylesheetChoice = typeof ZIP_QUIET_CSS | typeof ZIP_CSS_DEFAULT | typeof ZIP_CSS_NONE;

export interface ZipehrVariantOption {
  id: ZipehrVariant;
  label: string;
  extension: string;
  mime: string;
  isMarkup: boolean;
}

export const ZIP_VARIANT_OPTIONS: readonly ZipehrVariantOption[] = [
  {
    id: "zipehr.html5.short",
    label: "zipehr.html5.short",
    extension: "html",
    mime: "text/html",
    isMarkup: true,
  },
  {
    id: "zipehr.html5.full",
    label: "zipehr.html5.full",
    extension: "html",
    mime: "text/html",
    isMarkup: true,
  },
  {
    id: "zipehr.html5.emoji",
    label: "zipehr.html5.emoji",
    extension: "html",
    mime: "text/html",
    isMarkup: true,
  },
  {
    id: "zipehr.xhtml",
    label: "zipehr.xhtml",
    extension: "xhtml",
    mime: "application/xhtml+xml",
    isMarkup: true,
  },
  {
    id: "zipehr.json",
    label: "zipehr.json",
    extension: "json",
    mime: "application/json",
    isMarkup: false,
  },
  {
    id: "zipehr.yaml",
    label: "zipehr.yaml",
    extension: "yaml",
    mime: "application/yaml",
    isMarkup: false,
  },
];

const VARIANT_BASE_CSS: Partial<Record<ZipehrVariant, string>> = {
  "zipehr.html5.short": "zipehr-html5-short.css",
  "zipehr.html5.full": "zipehr-html5-full.css",
  "zipehr.html5.emoji": "zipehr-html5-emoji.css",
  "zipehr.xhtml": "zipehr-xhtml.css",
};

export function resolveComposedZipehrCss(
  variant: ZipehrVariant,
  stylesheet: ZipehrStylesheetChoice = ZIP_QUIET_CSS,
  cssFiles: Record<string, string> = zipehrCssFiles(),
): { css: string; usesQuietScript: boolean } {
  const baseKey = VARIANT_BASE_CSS[variant];
  if (!baseKey || stylesheet === ZIP_CSS_NONE) {
    return { css: "", usesQuietScript: false };
  }
  const baseCss = cssFiles[baseKey] ?? "";
  if (stylesheet === ZIP_QUIET_CSS && variant.startsWith("zipehr.html5.")) {
    const quietOverlay = cssFiles[ZIP_QUIET_CSS] ?? "";
    return {
      css: quietOverlay ? composeQuietStructureCss(baseCss, quietOverlay) : baseCss,
      usesQuietScript: true,
    };
  }
  return { css: baseCss, usesQuietScript: false };
}

export type ZipehrTestRunRender =
  | { applicable: false }
  | { applicable: true; available: false; reason: string }
  | {
    applicable: true;
    available: true;
    variant: ZipehrVariant;
    isMarkup: boolean;
    code: string;
    previewHtml: string;
    usesQuietScript: boolean;
    extension: string;
    mime: string;
    charCount: number;
    rawCharCount: number;
  };

export async function renderTestOutputAsZipehr(
  output: unknown,
  target: TargetDefinition | null | undefined,
  options: {
    variant?: ZipehrVariant;
    stylesheet?: ZipehrStylesheetChoice;
    flatDialect?: OpenEhrFlatDialect;
    cssFiles?: Record<string, string>;
  } = {},
): Promise<ZipehrTestRunRender> {
  if (!target || target.format !== "openehr-template") {
    return { applicable: false };
  }
  if (output == null) {
    return {
      applicable: true,
      available: false,
      reason: "No Conversion Test Run output yet.",
    };
  }
  const resolved = canonicalOpenEhrFromTestOutput(output, target, {
    flatDialect: options.flatDialect,
  });
  if (!resolved) {
    return {
      applicable: true,
      available: false,
      reason: "Conversion Test Run output is not a valid openEHR composition yet.",
    };
  }

  const variant = options.variant ?? ZIP_DEFAULT_VARIANT;
  const stylesheet = options.stylesheet ?? ZIP_QUIET_CSS;
  const meta = ZIP_VARIANT_OPTIONS.find((v) => v.id === variant) ?? ZIP_VARIANT_OPTIONS[0]!;
  const rawCharCount = typeof output === "string"
    ? output.length
    : JSON.stringify(output, null, 2).length;

  let code: string;
  if (
    variant === "zipehr.html5.short" ||
    variant === "zipehr.html5.full" ||
    variant === "zipehr.html5.emoji"
  ) {
    code = await serializeToHtml5Variant(resolved.canonical, variant, {
      template: resolved.opt
        ? {
          operationalTemplate: resolved.opt,
          webTemplate: resolved.webTemplate,
        }
        : undefined,
    });
  } else if (variant === "zipehr.xhtml") {
    await ensureLetterCodeMapLoaded();
    code = await serializeCanonicalToXhtml(resolved.canonical);
  } else if (variant === "zipehr.json") {
    const map = await loadSymbolMap("emoji");
    code = serializeZipehrPlainToJson(convertObjectDirect(resolved.canonical, map));
  } else {
    const map = await loadSymbolMap("emoji");
    code = serializeZipehrPlainToYaml(convertObjectEhrtslib(resolved.canonical, map));
  }

  if (!meta.isMarkup) {
    return {
      applicable: true,
      available: true,
      variant,
      isMarkup: false,
      code,
      previewHtml: "",
      usesQuietScript: false,
      extension: meta.extension,
      mime: meta.mime,
      charCount: code.length,
      rawCharCount,
    };
  }

  const { css, usesQuietScript } = resolveComposedZipehrCss(
    variant,
    stylesheet,
    options.cssFiles,
  );
  const previewHtml = buildZipehrPreviewDocument(code, css, {
    quietStructureTooltips: usesQuietScript,
  });

  return {
    applicable: true,
    available: true,
    variant,
    isMarkup: true,
    code,
    previewHtml,
    usesQuietScript,
    extension: meta.extension,
    mime: meta.mime,
    charCount: code.length,
    rawCharCount,
  };
}
