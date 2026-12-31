import { assertEquals } from "@std/assert";
import {
  classifyScreenWidth,
  normalizeUiSize,
  screenClassStorageKey,
  shouldAutoFoldLowerPane,
} from "../src/ui/screen_class.ts";

Deno.test("Wave 5: screen-class breakpoints match wide >= 1800, Karolinska laptop 1536x960, stacked <= 1100", () => {
  assertEquals(classifyScreenWidth(1920), "wide");
  assertEquals(classifyScreenWidth(1800), "wide");
  assertEquals(classifyScreenWidth(1799), "laptop");
  assertEquals(classifyScreenWidth(1536), "laptop"); // 1920x1200 @ 125%
  assertEquals(classifyScreenWidth(1101), "laptop");
  assertEquals(classifyScreenWidth(1100), "stacked");
  assertEquals(classifyScreenWidth(768), "stacked");
});

Deno.test("Wave 5: shouldAutoFoldLowerPane keeps Karolinska 1536x960 and testMode unfolded", () => {
  assertEquals(shouldAutoFoldLowerPane(1536, 960, false), false);
  assertEquals(shouldAutoFoldLowerPane(1366, 720, false), true);
  assertEquals(shouldAutoFoldLowerPane(1366, 720, true), false);
  assertEquals(shouldAutoFoldLowerPane(1920, 720, false), false);
});

Deno.test("Wave 5: per-class storage keys and UI size normalization", () => {
  assertEquals(screenClassStorageKey("layout-main", "wide"), "layout-main:wide");
  assertEquals(screenClassStorageKey("layout-main", "laptop"), "layout-main:laptop");
  assertEquals(normalizeUiSize("compact"), "compact");
  assertEquals(normalizeUiSize("large"), "large");
  assertEquals(normalizeUiSize("unknown"), "normal");
});
