"use client";

import { useEffect } from "react";

const analysisAnchors = new Set(["source", "boundary", "curves", "idf-results", "retrieved-precipitation-plot", "gcm-precipitation-plot", "cmip-custom-exponent"]);

export default function LegacyAtlasLinks() {
  useEffect(() => {
    const { hash, search } = window.location;
    const anchor = hash.slice(1);
    if (anchor === "source-ranking" || anchor === "compare-online-sources") {
      window.location.replace(`/source-ranking${search}`);
    } else if (analysisAnchors.has(anchor) || /^(report(?:-|$)|native-subdaily-)/.test(anchor)) {
      window.location.replace(`/analysis${search}${hash}`);
    }
  }, []);
  return null;
}
