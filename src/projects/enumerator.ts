import fs from "node:fs";
import path from "node:path";

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".turbo",
  "__pycache__",
  ".venv",
  "venv",
  "target",
  "data",
  "chroma",
]);

const SECRET_FILENAME_PATTERNS: RegExp[] = [
  /^\.env(\..+)?$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.pfx$/i,
  /\.p12$/i,
  /^id_rsa/i,
  /^id_ed25519/i,
  /credentials\.json$/i,
  /secrets?\.(json|ya?ml|toml)$/i,
];

const SECRET_CONTENT_PATTERNS: RegExp[] = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16})\b/,
];

const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".rs",
  ".go",
  ".sql",
  ".json",
  ".md",
  ".yaml",
  ".yml",
  ".toml",
]);

export interface EnumeratedFile {
  relativePath: string;
  absolutePath: string;
  language: string;
  sizeBytes: number;
}

export function isSecretFileName(fileName: string): boolean {
  return SECRET_FILENAME_PATTERNS.some((p) => p.test(fileName));
}

export function containsSecretContent(content: string): boolean {
  return SECRET_CONTENT_PATTERNS.some((p) => p.test(content));
}

export function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".ts":
    case ".tsx":
      return "typescript";
    case ".js":
    case ".jsx":
    case ".mjs":
    case ".cjs":
      return "javascript";
    case ".py":
      return "python";
    case ".rs":
      return "rust";
    case ".go":
      return "go";
    case ".sql":
      return "sql";
    case ".json":
      return "json";
    case ".md":
      return "markdown";
    case ".yaml":
    case ".yml":
      return "yaml";
    case ".toml":
      return "toml";
    default:
      return "text";
  }
}

export function enumerateProjectFiles(
  rootPath: string,
  options: { maxFileSizeBytes?: number } = {},
): EnumeratedFile[] {
  const absRoot = path.resolve(rootPath);
  const maxFileSizeBytes = options.maxFileSizeBytes ?? 512 * 1024;
  const results: EnumeratedFile[] = [];

  function walk(dir: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;

      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }

      if (!entry.isFile()) continue;
      if (isSecretFileName(entry.name)) continue;

      const ext = path.extname(entry.name).toLowerCase();
      if (!SOURCE_EXTENSIONS.has(ext)) continue;

      const stat = fs.statSync(fullPath);
      if (stat.size > maxFileSizeBytes || stat.size === 0) continue;

      results.push({
        relativePath: path.relative(absRoot, fullPath).replace(/\\/g, "/"),
        absolutePath: fullPath,
        language: detectLanguage(fullPath),
        sizeBytes: stat.size,
      });
    }
  }

  walk(absRoot);
  return results.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}
