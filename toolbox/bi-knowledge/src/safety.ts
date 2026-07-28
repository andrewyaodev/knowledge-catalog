import type { ValidationIssue } from "./contracts.js";

export interface SafetyPattern {
  id: string;
  description: string;
  pattern: RegExp;
}

export interface SafetyConfig {
  patterns: readonly SafetyPattern[];
}

export const defaultSafetyConfig: SafetyConfig = {
  patterns: [
    {
      id: "private_key",
      description: "private key material",
      pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
    },
    {
      id: "bearer_token",
      description: "authorization bearer token",
      pattern: /authorization\s*[:=]\s*bearer\s+[a-z0-9._~+/=-]{16,}/i,
    },
    {
      id: "azure_devops_pat",
      description: "Azure DevOps personal access token",
      pattern: /\b(?:[a-z0-9]{75}AZDO[a-z0-9]{5}|[a-z0-9]{52})\b/i,
    },
    {
      id: "client_secret",
      description: "client secret assignment",
      pattern: /client[_-]?secret\s*[:=]\s*["']?[^\s"',}]{8,}/i,
    },
    {
      id: "password",
      description: "password assignment",
      pattern: /password\s*[:=]\s*["']?[^\s"',}]{8,}/i,
    },
  ],
};

export function scanUnsafeContent(
  content: string,
  path: string,
  config: SafetyConfig = defaultSafetyConfig,
): ValidationIssue[] {
  return config.patterns
    .filter(({ pattern }) => {
      pattern.lastIndex = 0;
      return pattern.test(content);
    })
    .map(({ id, description }) => ({
      severity: "error",
      code: `unsafe_${id}`,
      message: `Blocked content that appears to contain ${description}`,
      path,
    }));
}
