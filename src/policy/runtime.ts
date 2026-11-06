import { posix } from "node:path";
import { AgentError, ExitCode } from "../errors/errors.js";

const aliasPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
// No credentials, arbitrary URLs, implicit tags, local paths, or launcher options.
const imageSourcePattern = /^(?:docker|oras):\/\/(?:[A-Za-z0-9][A-Za-z0-9.-]*(?::[0-9]{1,5})?\/)?[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}|@sha256:[a-f0-9]{64})$/;
const packagePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[A-Za-z0-9][A-Za-z0-9._-]*(?:,[A-Za-z0-9][A-Za-z0-9._-]*)*\])?==[0-9][A-Za-z0-9.!+_-]*$/;

function entries(value: unknown, key: string, destinations: Record<string, string>): [string, unknown][] {
  if (value === undefined) return [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AgentError("CONFIGURATION_ERROR", `${key} must be an alias mapping.`, ExitCode.General);
  }
  const pairs = Object.entries(value);
  for (const [alias] of pairs) {
    if (!aliasPattern.test(alias) || !Object.hasOwn(destinations, alias)) {
      throw new AgentError("CONFIGURATION_ERROR", `${key} aliases must have a matching allowed runtime destination.`, ExitCode.General);
    }
    const path = destinations[alias]!;
    if (posix.normalize(path) !== path || path.endsWith("/")) {
      throw new AgentError("CONFIGURATION_ERROR", `${key}.${alias} requires a normalized absolute destination path.`, ExitCode.General);
    }
  }
  return pairs;
}

export function imageSources(value: unknown, destinations: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [alias, source] of entries(value, "allowed_image_sources", destinations)) {
    if (typeof source !== "string" || source.length > 2048 || !imageSourcePattern.test(source)) {
      throw new AgentError("CONFIGURATION_ERROR", "Image sources must be docker:// or oras:// references with an explicit tag or sha256 digest and no credentials.", ExitCode.General);
    }
    if (!destinations[alias]!.endsWith(".sif")) {
      throw new AgentError("CONFIGURATION_ERROR", "Image pull destinations must end in .sif.", ExitCode.General);
    }
    result[alias] = source;
  }
  return result;
}

export function virtualenvPackages(value: unknown, destinations: Record<string, string>): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [alias, packages] of entries(value, "allowed_virtualenv_packages", destinations)) {
    if (!Array.isArray(packages) || packages.length > 128 || new Set(packages).size !== packages.length ||
        packages.some((entry) => typeof entry !== "string" || entry.length > 256 || !packagePattern.test(entry))) {
      throw new AgentError("CONFIGURATION_ERROR", "Virtualenv packages must be at most 128 unique name==version pins; URLs, paths, options and wildcard versions are not accepted.", ExitCode.General);
    }
    result[alias] = packages as string[];
  }
  return result;
}
