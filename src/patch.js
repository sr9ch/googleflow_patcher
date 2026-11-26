(function initializeFlowPatch(globalScope) {
  const COUNTRY_GUARD_PATTERN =
    /if\(\s*!\s*[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\(\)\s*\)(?=return[^;]{0,256}["']\/unsupported-country["'])/g;
  const AGE_GUARD_PATTERN =
    /if\(\s*!\s*[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\(\)\s*\)(?=return[^;]{0,256}["']\/age-restricted["'])/g;
  const REGION_FLAG_PATTERN = /_\.(?:uu|pu)\(a,\s*31\)/g;
  const AGE_FLAG_PATTERN = /_\.(?:uu|pu)\(a,\s*32\)/g;
  const UNSUPPORTED_ROUTE_LITERAL_PATTERN = /(["'])\/unsupported-country\1/g;

  function result(ok, source, strategy, error = null) {
    return { ok, source, strategy, error };
  }

  function isIdentifierChar(char) {
    return /[\w$]/.test(char || "");
  }

  function findReturnStart(source, beforeIndex) {
    for (let index = beforeIndex - 1; index >= 0; index -= 1) {
      const char = source[index];

      if (char === ";" || char === "{" || char === "}") {
        return -1;
      }

      if (
        char === "r" &&
        source.startsWith("return", index) &&
        !isIdentifierChar(source[index - 1]) &&
        !isIdentifierChar(source[index + 6])
      ) {
        return index;
      }
    }

    return -1;
  }

  function findStatementEnd(source, startIndex) {
    let quote = null;
    let escaped = false;
    let depth = 0;

    for (let index = startIndex; index < source.length; index += 1) {
      const char = source[index];

      if (quote) {
        if (escaped) {
          escaped = false;
        } else if (char === "\\") {
          escaped = true;
        } else if (char === quote) {
          quote = null;
        }
        continue;
      }

      if (char === '"' || char === "'" || char === "`") {
        quote = char;
        continue;
      }

      if (char === "(" || char === "[" || char === "{") {
        depth += 1;
        continue;
      }

      if (char === ")" || char === "]" || char === "}") {
        depth -= 1;
        continue;
      }

      if (char === ";" && depth === 0) {
        return index + 1;
      }
    }

    return -1;
  }

  function findUnsupportedRedirects(source) {
    const matches = [];
    const seen = new Set();
    let literalMatch;

    UNSUPPORTED_ROUTE_LITERAL_PATTERN.lastIndex = 0;
    while ((literalMatch = UNSUPPORTED_ROUTE_LITERAL_PATTERN.exec(source))) {
      const returnStart = findReturnStart(source, literalMatch.index);
      if (returnStart < 0) {
        continue;
      }

      const statementEnd = findStatementEnd(source, returnStart + 6);
      if (statementEnd < 0) {
        continue;
      }

      const statement = source.slice(returnStart, statementEnd);
      if (
        !statement.includes('"/unsupported-country"') &&
        !statement.includes("'/unsupported-country'")
      ) {
        continue;
      }

      if (!seen.has(returnStart)) {
        seen.add(returnStart);
        matches.push({ start: returnStart, end: statementEnd });
      }
    }

    return matches;
  }

  function patchRouteRedirect(source) {
    const matches = findUnsupportedRedirects(source);

    if (matches.length !== 1) {
      return result(
        false,
        source,
        null,
        `Unsupported-country redirect was not unique (found=${matches.length}).`
      );
    }

    const patchedSource =
      source.slice(0, matches[0].start) + "return!0;" + source.slice(matches[0].end);

    if (findUnsupportedRedirects(patchedSource).length !== 0) {
      return result(
        false,
        source,
        null,
        "Unsupported-country redirect is still present after patching."
      );
    }

    return result(true, patchedSource, "route-redirect-v2");
  }

  function patchRouteGuard(source) {
    const countryMatches = source.match(COUNTRY_GUARD_PATTERN) || [];
    const ageMatches = source.match(AGE_GUARD_PATTERN) || [];

    if (countryMatches.length === 1 && ageMatches.length === 1) {
      const patchedSource = source.replace(COUNTRY_GUARD_PATTERN, "if(false)");
      const remainingCountryGuards =
        patchedSource.match(COUNTRY_GUARD_PATTERN) || [];
      const remainingAgeGuards = patchedSource.match(AGE_GUARD_PATTERN) || [];

      if (
        remainingCountryGuards.length === 0 &&
        remainingAgeGuards.length === 1
      ) {
        return result(true, patchedSource, "route-guard-v1");
      }
    }

    return result(
      false,
      source,
      null,
      `Adaptive route guard was not unique (country=${countryMatches.length}, age=${ageMatches.length}).`
    );
  }

  function patchKnownFieldAccessor(source) {
    const regionMatches = source.match(REGION_FLAG_PATTERN) || [];
    const ageMatches = source.match(AGE_FLAG_PATTERN) || [];

    if (regionMatches.length !== 1 || ageMatches.length !== 1) {
      return result(
        false,
        source,
        null,
        `Known field accessor was not unique (region=${regionMatches.length}, age=${ageMatches.length}).`
      );
    }

    return result(
      true,
      source.replace(REGION_FLAG_PATTERN, "true"),
      "known-field-accessor-v1"
    );
  }

  function patchSource(source) {
    if (typeof source !== "string" || source.length === 0) {
      return result(false, source, null, "Bundle source is empty or invalid.");
    }

    const redirectResult = patchRouteRedirect(source);
    if (redirectResult.ok) {
      return redirectResult;
    }

    const routeResult = patchRouteGuard(source);
    if (routeResult.ok) {
      return routeResult;
    }

    const fieldResult = patchKnownFieldAccessor(source);
    if (fieldResult.ok) {
      return fieldResult;
    }

    return result(
      false,
      source,
      null,
      `${redirectResult.error} ${routeResult.error} ${fieldResult.error}`
    );
  }

  globalScope.FlowPatch = Object.freeze({ patchSource });
})(globalThis);
