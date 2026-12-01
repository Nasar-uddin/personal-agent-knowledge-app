import ts from "typescript";

export interface ExtractedSymbol {
  name: string;
  kind: "function" | "class" | "interface" | "type" | "enum" | "variable" | "method";
  exported: boolean;
  line: number;
  endLine: number;
}

export interface CodeChunk {
  index: number;
  symbolName?: string;
  startLine: number;
  endLine: number;
  content: string;
}

export interface FileAnalysis {
  summary: string;
  symbols: ExtractedSymbol[];
  imports: string[];
  todos: string[];
  chunks: CodeChunk[];
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  return Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
}

function getLine(sourceFile: ts.SourceFile, pos: number): number {
  return sourceFile.getLineAndCharacterOfPosition(pos).line + 1;
}

function extractTodos(content: string): string[] {
  const todos: string[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/\b(TODO|FIXME)\b[:\s]*(.+)$/i);
    if (match) {
      todos.push(`L${i + 1}: ${match[1].toUpperCase()} ${match[2].trim()}`);
    }
  }
  return todos;
}

function analyzeTypeScriptOrJs(filePath: string, content: string): FileAnalysis {
  const scriptKind = filePath.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : filePath.endsWith(".jsx")
      ? ts.ScriptKind.JSX
      : filePath.endsWith(".js") || filePath.endsWith(".mjs") || filePath.endsWith(".cjs")
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;

  const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind);
  const symbols: ExtractedSymbol[] = [];
  const imports = new Set<string>();
  const chunks: CodeChunk[] = [];

  for (const stmt of sourceFile.statements) {
    const startLine = getLine(sourceFile, stmt.getStart(sourceFile));
    const endLine = getLine(sourceFile, stmt.getEnd());
    const exported = hasExportModifier(stmt);

    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      imports.add(stmt.moduleSpecifier.text);
      continue;
    }

    if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      imports.add(stmt.moduleSpecifier.text);
      continue;
    }

    let symbolName: string | undefined;
    let kind: ExtractedSymbol["kind"] | undefined;

    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      symbolName = stmt.name.text;
      kind = "function";
    } else if (ts.isClassDeclaration(stmt) && stmt.name) {
      symbolName = stmt.name.text;
      kind = "class";
      for (const member of stmt.members) {
        if (ts.isMethodDeclaration(member) && member.name) {
          symbols.push({
            name: `${stmt.name.text}.${member.name.getText(sourceFile)}`,
            kind: "method",
            exported,
            line: getLine(sourceFile, member.getStart(sourceFile)),
            endLine: getLine(sourceFile, member.getEnd()),
          });
        }
      }
    } else if (ts.isInterfaceDeclaration(stmt)) {
      symbolName = stmt.name.text;
      kind = "interface";
    } else if (ts.isTypeAliasDeclaration(stmt)) {
      symbolName = stmt.name.text;
      kind = "type";
    } else if (ts.isEnumDeclaration(stmt)) {
      symbolName = stmt.name.text;
      kind = "enum";
    } else if (ts.isVariableStatement(stmt)) {
      const decl = stmt.declarationList.declarations[0];
      if (decl && ts.isIdentifier(decl.name)) {
        symbolName = decl.name.text;
        kind = "variable";
      }
    }

    if (symbolName && kind) {
      symbols.push({ name: symbolName, kind, exported, line: startLine, endLine });
      chunks.push({
        index: chunks.length,
        symbolName,
        startLine,
        endLine,
        content: stmt.getText(sourceFile),
      });
    }
  }

  if (chunks.length === 0 && content.trim()) {
    const lines = content.split(/\r?\n/);
    chunks.push({
      index: 0,
      startLine: 1,
      endLine: lines.length,
      content: content.slice(0, 2000),
    });
  }

  const todos = extractTodos(content);
  const symbolSummary =
    symbols.length > 0
      ? `Symbols: ${symbols.slice(0, 8).map((s) => s.name).join(", ")}`
      : "No top-level symbols";

  return {
    summary: `${filePath} (${symbols.length} symbols, ${imports.size} imports). ${symbolSummary}`,
    symbols,
    imports: Array.from(imports),
    todos,
    chunks,
  };
}

function analyzeGenericCode(filePath: string, content: string, language: string): FileAnalysis {
  const lines = content.split(/\r?\n/);
  const symbols: ExtractedSymbol[] = [];
  const imports = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (language === "python") {
      const defMatch = line.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
      if (defMatch) symbols.push({ name: defMatch[1], kind: "function", exported: true, line: i + 1, endLine: i + 1 });
      const clsMatch = line.match(/^class\s+([A-Za-z_]\w*)/);
      if (clsMatch) symbols.push({ name: clsMatch[1], kind: "class", exported: true, line: i + 1, endLine: i + 1 });
      const impMatch = line.match(/^(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/);
      if (impMatch) imports.add(impMatch[1] ?? impMatch[2]);
    }
  }

  const chunks: CodeChunk[] = [];
  const windowLines = 80;
  for (let start = 0; start < lines.length; start += windowLines) {
    const slice = lines.slice(start, start + windowLines);
    chunks.push({
      index: chunks.length,
      startLine: start + 1,
      endLine: start + slice.length,
      content: slice.join("\n"),
    });
  }

  return {
    summary: `${filePath} (${language}, ${lines.length} lines)`,
    symbols,
    imports: Array.from(imports),
    todos: extractTodos(content),
    chunks,
  };
}

export function analyzeSourceFile(filePath: string, content: string, language: string): FileAnalysis {
  if (language === "typescript" || language === "javascript") {
    return analyzeTypeScriptOrJs(filePath, content);
  }
  return analyzeGenericCode(filePath, content, language);
}
