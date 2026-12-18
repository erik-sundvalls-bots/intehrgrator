/**
 * ehrtslib is loaded from the jsDelivr URL pinned in deno.json (`ehrtslib/`).
 * Terminology XML is fetched from that same prefix; the web build inlines it.
 */
// Imported (not read from disk) so a compiled desktop binary carries it: the
// binary has no deno.json next to this file, and reading it crashed the app at start.
import denoConfig from "../../deno.json" with { type: "json" };

export function ehrtslibCdnPrefix(): string {
  const prefix = (denoConfig as { imports?: Record<string, string> }).imports?.["ehrtslib/"];
  if (typeof prefix !== "string" || !prefix.startsWith("https://")) {
    throw new Error(
      `deno.json imports["ehrtslib/"] must be the jsDelivr release prefix, got ${String(prefix)}`,
    );
  }
  return prefix.endsWith("/") ? prefix : `${prefix}/`;
}

export async function fetchEhrtslibText(relativePath: string): Promise<string> {
  const url = new URL(relativePath, ehrtslibCdnPrefix());
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`GET ${url.href} failed (${res.status})`);
  }
  return await res.text();
}

export async function fetchEhrtslibTerminologyXml(): Promise<{ en: string; ext: string }> {
  const [en, ext] = await Promise.all([
    fetchEhrtslibText("terminology_data/openehr_terminology_en.xml"),
    fetchEhrtslibText("terminology_data/openehr_external_terminologies.xml"),
  ]);
  return { en, ext };
}

export const ZIPEHR_CSS_FILENAMES = [
  "zipehr-html5-short.css",
  "zipehr-html5-full.css",
  "zipehr-html5-emoji.css",
  "zipehr-xhtml.css",
  "zipehr-html5-quiet-structure.css",
] as const;

export async function fetchEhrtslibZipehrCss(): Promise<Record<string, string>> {
  const entries = await Promise.all(
    ZIPEHR_CSS_FILENAMES.map(async (name) =>
      [name, await fetchEhrtslibText(`serialization/zipehr/css/${name}`)] as const
    ),
  );
  return Object.fromEntries(entries);
}
