/**
 * Official ZipEHR HTML5/XHTML preview stylesheets from the pinned ehrtslib release.
 * Tests/Deno fetch them; the web & extension bundles inline them (see scripts/build.ts)
 * so previews work 100% offline.
 */
import { fetchEhrtslibZipehrCss } from "./ehrtslib_cdn.ts";

const css = await fetchEhrtslibZipehrCss();

export function zipehrCssFiles(): Record<string, string> {
  return css;
}
