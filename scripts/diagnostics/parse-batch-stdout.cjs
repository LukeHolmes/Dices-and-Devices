#!/usr/bin/env node
// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
"use strict";

function extractBatchSummary(stdout) {
  const text = String(stdout || "");
  const anchor = text.lastIndexOf('"summary"');
  if (anchor < 0) return null;
  const start = text.lastIndexOf("{", anchor);
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        const parsed = JSON.parse(text.slice(start, i + 1));
        return parsed.summary || null;
      }
    }
  }
  return null;
}

module.exports = { extractBatchSummary };