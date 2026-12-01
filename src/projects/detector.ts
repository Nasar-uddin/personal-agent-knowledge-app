import fs from "node:fs";
import path from "node:path";

export interface ProjectInfo {
  name: string;
  rootPath: string;
  projectType: "node" | "python" | "rust" | "go" | "unknown";
  packageManager: "npm" | "pnpm" | "yarn" | "bun" | "pip" | "uv" | "poetry" | "cargo" | "go" | "unknown";
  manifestPath?: string;
  readmePath?: string;
  scripts: Record<string, string>;
}

export function detectProject(rootPath: string): ProjectInfo {
  const absRoot = path.resolve(rootPath);
  let name = path.basename(absRoot);
  let projectType: ProjectInfo["projectType"] = "unknown";
  let packageManager: ProjectInfo["packageManager"] = "unknown";
  let manifestPath: string | undefined;
  let scripts: Record<string, string> = {};

  const pkgPath = path.join(absRoot, "package.json");
  if (fs.existsSync(pkgPath)) {
    projectType = "node";
    manifestPath = pkgPath;
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8")) as {
        name?: string;
        scripts?: Record<string, string>;
      };
      if (pkg.name) name = pkg.name;
      if (pkg.scripts) scripts = pkg.scripts;
    } catch {
      // Ignore malformed package.json
    }

    if (fs.existsSync(path.join(absRoot, "pnpm-lock.yaml"))) {
      packageManager = "pnpm";
    } else if (fs.existsSync(path.join(absRoot, "yarn.lock"))) {
      packageManager = "yarn";
    } else if (fs.existsSync(path.join(absRoot, "bun.lockb")) || fs.existsSync(path.join(absRoot, "bun.lock"))) {
      packageManager = "bun";
    } else {
      packageManager = "npm";
    }
  } else if (fs.existsSync(path.join(absRoot, "pyproject.toml"))) {
    projectType = "python";
    manifestPath = path.join(absRoot, "pyproject.toml");
    packageManager = fs.existsSync(path.join(absRoot, "uv.lock"))
      ? "uv"
      : fs.existsSync(path.join(absRoot, "poetry.lock"))
        ? "poetry"
        : "pip";
  } else if (fs.existsSync(path.join(absRoot, "Cargo.toml"))) {
    projectType = "rust";
    manifestPath = path.join(absRoot, "Cargo.toml");
    packageManager = "cargo";
  } else if (fs.existsSync(path.join(absRoot, "go.mod"))) {
    projectType = "go";
    manifestPath = path.join(absRoot, "go.mod");
    packageManager = "go";
  }

  const readmeCandidates = ["README.md", "Readme.md", "readme.md", "README.txt"];
  const readmeFile = readmeCandidates.find((f) => fs.existsSync(path.join(absRoot, f)));

  return {
    name,
    rootPath: absRoot,
    projectType,
    packageManager,
    manifestPath,
    readmePath: readmeFile ? path.join(absRoot, readmeFile) : undefined,
    scripts,
  };
}
