// Fails when z3code's own source can start a program that scripts/allowed-programs.txt does not
// list. It parses TypeScript and JavaScript with the compiler API, one file at a time.
// The compiler API is only in the legacy package; TypeScript 7 no longer exports it.
import ts from "typescript-legacy";

import {
  type CheckProblem,
  isMainModule,
  readRepoFile,
  readScannedSources,
  reportProblems,
  type SourceFile,
} from "./lib/egress-scan-scope.ts";

export const programListPath = "scripts/allowed-programs.txt";

const childProcessModules = new Set(["child_process", "node:child_process"]);
const childProcessFunctions = new Set([
  "spawn",
  "spawnSync",
  "exec",
  "execSync",
  "execFile",
  "execFileSync",
  "fork",
]);
const shellFunctions = new Set(["exec", "execSync"]);
const ptyModules = new Set(["node-pty"]);
const effectProcessModules = new Set(["effect/process/ChildProcess"]);
const effectProcessFunctions = new Set(["make", "prefix"]);
// Source text inside a string that loads a process module: code run in an inline worker or by
// `node -e`, which the parser sees only as a string.
const inlineProcessCode =
  /(?:require\s*\(\s*|from\s+|import\s*\(\s*)\\?["'`](?:node:)?(?:child_process|node-pty)\\?["'`]/;

export interface Wrapper {
  readonly key: string;
  readonly callee: string;
  readonly argument: ReadonlyArray<string>;
}

export type ProgramFinding =
  | {
      readonly kind: "program";
      readonly path: string;
      readonly line: number;
      readonly name: string;
    }
  | {
      readonly kind: "variable";
      readonly path: string;
      readonly line: number;
      readonly key: string;
    }
  | { readonly kind: "shell"; readonly path: string; readonly line: number; readonly key: string };

type ModuleKind = "child_process" | "pty" | "effect";

interface Bindings {
  readonly namespaces: Map<string, ModuleKind>;
  readonly functions: Map<string, { readonly module: ModuleKind; readonly name: string }>;
  readonly constants: (name: ts.Identifier) => ts.Expression | undefined;
  readonly importedNames: Map<string, string>;
  readonly namespaceImports: Map<string, string>;
}

function moduleKindOf(specifier: string): ModuleKind | undefined {
  if (childProcessModules.has(specifier)) return "child_process";
  if (ptyModules.has(specifier)) return "pty";
  if (effectProcessModules.has(specifier)) return "effect";
  return undefined;
}

function apiNames(kind: ModuleKind): ReadonlySet<string> {
  return kind === "child_process"
    ? childProcessFunctions
    : kind === "pty"
      ? new Set(["spawn"])
      : effectProcessFunctions;
}

function stripExpression(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isAwaitExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

// The module a value comes from when it is `require("x")`, `import("x")` or any helper called with
// the module name alone, such as a `createRequire` result.
function loadedModule(node: ts.Expression): ModuleKind | undefined {
  const expression = stripExpression(node);
  if (!ts.isCallExpression(expression) || expression.arguments.length !== 1) return undefined;
  const argument = expression.arguments[0]!;
  return ts.isStringLiteralLike(argument) ? moduleKindOf(argument.text) : undefined;
}

function collectBindings(source: ts.SourceFile): Bindings {
  const namespaces = new Map<string, ModuleKind>();
  const functions = new Map<string, { module: ModuleKind; name: string }>();
  const declarations = new Map<
    string,
    Array<{ scope: ts.Node | undefined; value: ts.Expression | undefined }>
  >();
  const importedNames = new Map<string, string>();
  const namespaceImports = new Map<string, string>();
  // A value that is a start function under another name: `Proc.spawn`, `spawn`, `promisify(execFile)`
  // or `spawn.bind(null)`.
  const functionAlias = (node: ts.Expression): { module: ModuleKind; name: string } | undefined => {
    const expression = stripExpression(node);
    if (ts.isIdentifier(expression)) return functions.get(expression.text);
    if (ts.isPropertyAccessExpression(expression)) {
      const owner = stripExpression(expression.expression);
      const module = ts.isIdentifier(owner) ? namespaces.get(owner.text) : undefined;
      if (module !== undefined && apiNames(module).has(expression.name.text)) {
        return { module, name: expression.name.text };
      }
      return undefined;
    }
    if (ts.isCallExpression(expression) && expression.arguments[0] !== undefined) {
      const callee = stripExpression(expression.expression);
      if (/(^|\.)promisify$/.test(callee.getText())) return functionAlias(expression.arguments[0]);
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === "bind") {
        return functionAlias(callee.expression);
      }
    }
    return undefined;
  };
  const bindPattern = (pattern: ts.ObjectBindingPattern, module: ModuleKind) => {
    for (const element of pattern.elements) {
      if (!ts.isIdentifier(element.name)) continue;
      const imported = element.propertyName ?? element.name;
      if (ts.isIdentifier(imported) && apiNames(module).has(imported.text)) {
        functions.set(element.name.text, { module, name: imported.text });
      }
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const imports = node.importClause?.namedBindings;
      if (imports !== undefined && ts.isNamespaceImport(imports)) {
        namespaceImports.set(imports.name.text, node.moduleSpecifier.text);
      } else if (imports !== undefined) {
        for (const element of imports.elements) {
          importedNames.set(element.name.text, node.moduleSpecifier.text);
        }
      }
      const module = moduleKindOf(node.moduleSpecifier.text);
      const clause = node.importClause;
      if (module !== undefined && clause !== undefined) {
        if (clause.name !== undefined) namespaces.set(clause.name.text, module);
        const named = clause.namedBindings;
        if (named !== undefined && ts.isNamespaceImport(named)) {
          namespaces.set(named.name.text, module);
        } else if (named !== undefined) {
          for (const element of named.elements) {
            const imported = (element.propertyName ?? element.name).text;
            if (imported === "default") namespaces.set(element.name.text, module);
            else if (apiNames(module).has(imported)) {
              functions.set(element.name.text, { module, name: imported });
            }
          }
        }
      }
      if (node.moduleSpecifier.text === "effect/process" && clause?.namedBindings !== undefined) {
        const named = clause.namedBindings;
        if (ts.isNamedImports(named)) {
          for (const element of named.elements) {
            if ((element.propertyName ?? element.name).text === "ChildProcess") {
              namespaces.set(element.name.text, "effect");
            }
          }
        }
      }
    } else if (ts.isImportEqualsDeclaration(node)) {
      const reference = node.moduleReference;
      if (ts.isExternalModuleReference(reference) && ts.isStringLiteral(reference.expression)) {
        const module = moduleKindOf(reference.expression.text);
        if (module !== undefined) namespaces.set(node.name.text, module);
      }
    } else if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node)) &&
      node.initializer !== undefined
    ) {
      // A parameter's default counts too: `execFile = NodeChildProcess.execFileSync`.
      const initializer = stripExpression(node.initializer);
      const module =
        loadedModule(initializer) ??
        (ts.isIdentifier(initializer) ? namespaces.get(initializer.text) : undefined);
      if (module !== undefined) {
        if (ts.isIdentifier(node.name)) namespaces.set(node.name.text, module);
        else if (ts.isObjectBindingPattern(node.name)) bindPattern(node.name, module);
      } else if (ts.isIdentifier(node.name)) {
        const alias = functionAlias(initializer);
        if (alias !== undefined) functions.set(node.name.text, alias);
      }
    }
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) &&
      ts.isIdentifier(node.name)
    ) {
      const isConst =
        ts.isVariableDeclaration(node) &&
        ts.isVariableDeclarationList(node.parent) &&
        (node.parent.flags & ts.NodeFlags.Const) !== 0;
      const declared = declarations.get(node.name.text) ?? [];
      declared.push({ scope: scopeOf(node), value: isConst ? node.initializer : undefined });
      declarations.set(node.name.text, declared);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const constants = (name: ts.Identifier) => {
    for (let current: ts.Node | undefined = name.parent; current; current = current.parent) {
      if (!isScope(current)) continue;
      const found = declarations.get(name.text)?.find((declared) => declared.scope === current);
      if (found !== undefined) return found.value;
    }
    return undefined;
  };
  return { namespaces, functions, constants, importedNames, namespaceImports };
}

function isScope(node: ts.Node): boolean {
  return (
    ts.isBlock(node) ||
    ts.isSourceFile(node) ||
    ts.isModuleBlock(node) ||
    ts.isCaseBlock(node) ||
    ts.isCatchClause(node) ||
    ts.isForStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isFunctionLike(node)
  );
}

function scopeOf(node: ts.Node): ts.Node | undefined {
  let current = node.parent;
  while (current !== undefined && !isScope(current)) current = current.parent;
  return current;
}

// The literal program names an expression can take, and whether some value is not a literal.
function programNames(
  node: ts.Expression,
  constants: (name: ts.Identifier) => ts.Expression | undefined,
  depth = 0,
): { readonly names: ReadonlyArray<string>; readonly variable: boolean } {
  const expression = stripExpression(node);
  if (ts.isStringLiteralLike(expression)) {
    return { names: expression.text.trim() === "" ? [] : [expression.text], variable: false };
  }
  if (ts.isPropertyAccessExpression(expression) && expression.getText() === "process.execPath") {
    return { names: ["process.execPath"], variable: false };
  }
  if (ts.isYieldExpression(expression) && expression.expression !== undefined) {
    return programNames(expression.expression, constants, depth + 1);
  }
  // A path built at run time, such as `${systemRoot}\System32\reg.exe` or a helper given the
  // program's name, still names its program; the start point is reported as well.
  if (ts.isTemplateExpression(expression)) {
    const tail = expression.templateSpans.at(-1)!.literal.text;
    const name = /[\\/]([\w.-]+)$/.exec(tail)?.[1];
    return { names: name === undefined ? [] : [name], variable: true };
  }
  if (ts.isCallExpression(expression)) {
    const names = expression.arguments.flatMap((argument) =>
      ts.isStringLiteralLike(argument) &&
      /^[\w.\\/-]*\w[\w.\\/-]*$/.test(argument.text) &&
      !argument.text.startsWith("-")
        ? [argument.text]
        : [],
    );
    return { names, variable: true };
  }
  const parts: Array<ts.Expression> = [];
  if (ts.isConditionalExpression(expression)) parts.push(expression.whenTrue, expression.whenFalse);
  else if (
    ts.isBinaryExpression(expression) &&
    (expression.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      expression.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  ) {
    parts.push(expression.left, expression.right);
  } else if (ts.isIdentifier(expression) && depth < 8) {
    const value = constants(expression);
    if (value !== undefined) parts.push(value);
  }
  if (parts.length === 0) return { names: [], variable: true };
  const results = parts.map((part) => programNames(part, constants, depth + 1));
  return {
    names: results.flatMap((result) => result.names),
    variable: results.some((result) => result.variable),
  };
}

function declaredName(node: ts.Node): string | undefined {
  if (
    !(
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isPropertyAssignment(node) ||
      ts.isPropertyDeclaration(node) ||
      ts.isVariableDeclaration(node)
    ) ||
    node.name === undefined ||
    !(ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
  ) {
    return undefined;
  }
  const owner = node.parent;
  const isMember =
    ts.isMethodDeclaration(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node);
  return isMember && ts.isClassLike(owner) && owner.name !== undefined
    ? `${owner.name.text}.${node.name.text}`
    : node.name.text;
}

// Where a start point sits: the nearest named function around it, preferring the span name of an
// `Effect.fn("Name")(function* ...)`, then a declared name; anonymous callbacks are skipped.
export function enclosingName(node: ts.Node): string {
  for (let current = node.parent; current !== undefined; current = current.parent) {
    if (ts.isFunctionExpression(current) || ts.isArrowFunction(current)) {
      const call = current.parent;
      if (
        ts.isCallExpression(call) &&
        ts.isCallExpression(call.expression) &&
        /(^|\.)fn$/.test(call.expression.expression.getText()) &&
        call.expression.arguments[0] !== undefined &&
        ts.isStringLiteral(call.expression.arguments[0])
      ) {
        return call.expression.arguments[0].text;
      }
      const name = declaredName(current) ?? declaredName(call);
      if (name !== undefined) return name;
      continue;
    }
    if (ts.isVariableDeclaration(current) || ts.isPropertyAssignment(current)) continue;
    const name = declaredName(current);
    if (name !== undefined) return name;
  }
  return "<module>";
}

// The program a wrapper call passes: an expression, `undefined` when it cannot be read (a value
// built elsewhere), or "absent" when the call has no such argument and so is not this wrapper.
function argumentAt(
  call: ts.CallExpression,
  path: ReadonlyArray<string>,
): ts.Expression | undefined | "absent" {
  let current: ts.Expression | undefined = call.arguments[Number(path[0])];
  if (current === undefined) return "absent";
  for (const property of path.slice(1)) {
    const object = stripExpression(current);
    if (!ts.isObjectLiteralExpression(object)) return undefined;
    const match = object.properties.find(
      (element): element is ts.PropertyAssignment | ts.ShorthandPropertyAssignment =>
        (ts.isPropertyAssignment(element) || ts.isShorthandPropertyAssignment(element)) &&
        ts.isIdentifier(element.name) &&
        element.name.text === property,
    );
    if (match === undefined) {
      return object.properties.some(ts.isSpreadAssignment) ? undefined : "absent";
    }
    current = ts.isShorthandPropertyAssignment(match) ? match.name : match.initializer;
  }
  return current;
}

const shellProgram = /(?:^|[\\/])(?:sh|bash|zsh|dash|fish|ksh|cmd|powershell|pwsh)(?:\.exe)?$/i;

// Arguments that hand a shell a script to run: `sh -c '...'`, `zsh -ilc '...'`, `cmd /c ...`. A
// program known by name that is not a shell, such as `git -c key=value`, takes `-c` as an option.
function runsScript(
  program: ts.Expression | undefined,
  args: ts.Expression | undefined,
  constants: (name: ts.Identifier) => ts.Expression | undefined,
): boolean {
  if (program === undefined || args === undefined) return false;
  const list = stripExpression(args);
  const first = ts.isArrayLiteralExpression(list) ? list.elements[0] : undefined;
  if (first === undefined || !ts.isStringLiteralLike(first)) return false;
  if (!/^(?:-[a-z]*c|\/[cd])$/i.test(first.text)) return false;
  const { names, variable } = programNames(program, constants);
  return variable || names.some((name) => shellProgram.test(name));
}

function hasShellOption(args: ReadonlyArray<ts.Expression>): boolean {
  return args.some((argument) => {
    const object = stripExpression(argument);
    return (
      ts.isObjectLiteralExpression(object) &&
      object.properties.some(
        (element) =>
          (ts.isPropertyAssignment(element) || ts.isShorthandPropertyAssignment(element)) &&
          ts.isIdentifier(element.name) &&
          element.name.text === "shell" &&
          !(
            ts.isPropertyAssignment(element) &&
            element.initializer.kind === ts.SyntaxKind.FalseKeyword
          ),
      )
    );
  });
}

function moduleBaseName(path: string): string {
  return (path.split("/").pop() ?? "").replace(/\.[cm]?[jt]sx?$/, "");
}

function calleeName(expression: ts.Expression): string | undefined {
  const callee = stripExpression(expression);
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return undefined;
}

function scriptKind(path: string): ts.ScriptKind {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(path)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function findInScript(file: SourceFile, wrappers: ReadonlyArray<Wrapper>): Array<ProgramFinding> {
  const source = ts.createSourceFile(
    file.path,
    file.content,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file.path),
  );
  const bindings = collectBindings(source);
  const findings: Array<ProgramFinding> = [];
  const lineOf = (node: ts.Node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  // `shell` marks a command line run by a shell, whose program is its first word.
  const record = (node: ts.Node, program: ts.Expression | undefined, shell: boolean) => {
    const line = lineOf(node);
    const key = `${file.path}#${enclosingName(node)}`;
    if (shell) findings.push({ kind: "shell", path: file.path, line, key });
    if (program === undefined) {
      findings.push({ kind: "variable", path: file.path, line, key });
      return;
    }
    const { names, variable } = programNames(program, bindings.constants);
    for (const name of names) {
      const program = shell ? (name.trim().split(/\s+/)[0] ?? "") : name;
      findings.push({ kind: "program", path: file.path, line, name: program });
    }
    if (variable) findings.push({ kind: "variable", path: file.path, line, key });
  };
  const apiOf = (callee: ts.Expression) => {
    const expression = stripExpression(callee);
    if (ts.isIdentifier(expression)) return bindings.functions.get(expression.text);
    if (ts.isPropertyAccessExpression(expression)) {
      const owner = stripExpression(expression.expression);
      const module = ts.isIdentifier(owner) ? bindings.namespaces.get(owner.text) : undefined;
      if (module !== undefined && apiNames(module).has(expression.name.text)) {
        return { module, name: expression.name.text };
      }
    }
    return undefined;
  };
  // `spawn(...)`, or the same function through `.call(thisArg, ...)` or `.apply(thisArg, [...])`.
  const startCall = (call: ts.CallExpression) => {
    const direct = apiOf(call.expression);
    if (direct !== undefined) return { api: direct, args: call.arguments };
    const callee = stripExpression(call.expression);
    if (!ts.isPropertyAccessExpression(callee) || !/^(?:call|apply)$/.test(callee.name.text)) {
      return undefined;
    }
    const api = apiOf(callee.expression);
    if (api === undefined) return undefined;
    if (callee.name.text === "call") return { api, args: call.arguments.slice(1) };
    const list = call.arguments[1] === undefined ? undefined : stripExpression(call.arguments[1]);
    return {
      api,
      args: list !== undefined && ts.isArrayLiteralExpression(list) ? list.elements : [],
    };
  };
  // A wrapper is called by name in its own file, or through an import of its module, matched by
  // the module's file name because the scan does not resolve package paths.
  const wrapperApplies = (wrapper: Wrapper, callee: ts.Expression) => {
    const wrapperFile = wrapper.key.slice(0, wrapper.key.indexOf("#"));
    const fromWrapperModule = (specifier: string | undefined) =>
      specifier !== undefined && moduleBaseName(specifier) === moduleBaseName(wrapperFile);
    const expression = stripExpression(callee);
    if (ts.isIdentifier(expression)) {
      return (
        wrapperFile === file.path || fromWrapperModule(bindings.importedNames.get(expression.text))
      );
    }
    if (!ts.isPropertyAccessExpression(expression)) return false;
    const owner = stripExpression(expression.expression);
    return ts.isIdentifier(owner) && fromWrapperModule(bindings.namespaceImports.get(owner.text));
  };
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const property = (name: string) =>
        node.properties.find(
          (element): element is ts.PropertyAssignment | ts.ShorthandPropertyAssignment =>
            (ts.isPropertyAssignment(element) || ts.isShorthandPropertyAssignment(element)) &&
            ts.isIdentifier(element.name) &&
            element.name.text === name,
        );
      // `{ command, args }` describes a program for a wrapper to start, wherever it is built, so
      // its literal names count. Handed straight to a call, it is a start point of its own.
      const command = property("command");
      // A schema that describes such an object is not one.
      const isSchemaField =
        (ts.isCallExpression(node.parent) &&
          /(^|\.)Struct$/.test(node.parent.expression.getText(source))) ||
        (command !== undefined &&
          ts.isPropertyAssignment(command) &&
          /^Schema\./.test(command.initializer.getText(source)));
      const args = property("args");
      if (command !== undefined && args !== undefined && !isSchemaField) {
        const value = ts.isShorthandPropertyAssignment(command)
          ? command.name
          : command.initializer;
        const script =
          ts.isPropertyAssignment(args) && runsScript(value, args.initializer, bindings.constants);
        if (ts.isCallExpression(node.parent) && node.parent.arguments.includes(node)) {
          record(node, value, script);
        } else {
          for (const name of programNames(value, bindings.constants).names) {
            findings.push({ kind: "program", path: file.path, line: lineOf(node), name });
          }
          if (script) {
            findings.push({
              kind: "shell",
              path: file.path,
              line: lineOf(node),
              key: `${file.path}#${enclosingName(node)}`,
            });
          }
        }
      }
    }
    if (
      (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
      inlineProcessCode.test(node.getText(source))
    ) {
      findings.push({
        kind: "variable",
        path: file.path,
        line: lineOf(node),
        key: `${file.path}#${enclosingName(node)}`,
      });
    }
    if (ts.isTaggedTemplateExpression(node)) {
      const tag = stripExpression(node.tag);
      const api = apiOf(ts.isCallExpression(tag) ? tag.expression : tag);
      if (api?.module === "effect") {
        const head = ts.isNoSubstitutionTemplateLiteral(node.template)
          ? node.template.text
          : node.template.head.text;
        const word = head.trimStart().split(/\s+/)[0] ?? "";
        const complete =
          ts.isNoSubstitutionTemplateLiteral(node.template) || /\s/.test(head.trimStart());
        record(
          node,
          word.length > 0 && complete ? ts.factory.createStringLiteral(word) : undefined,
          false,
        );
      }
    } else if (ts.isCallExpression(node)) {
      const start = startCall(node);
      if (start !== undefined) {
        const { api, args } = start;
        if (api.module === "child_process" && api.name === "fork") {
          record(node, ts.factory.createStringLiteral("process.execPath"), hasShellOption(args));
        } else if (
          api.module === "effect" &&
          args[0] !== undefined &&
          ts.isObjectLiteralExpression(stripExpression(args[0]))
        ) {
          // `make(options)` returns a template tag; the tagged template is the start point.
        } else {
          const shell =
            (api.module === "child_process" && shellFunctions.has(api.name)) ||
            hasShellOption(args) ||
            runsScript(args[0], args[1], bindings.constants);
          record(node, args[0], shell);
        }
      } else {
        const name = calleeName(node.expression);
        for (const wrapper of wrappers) {
          if (wrapper.callee !== name || !wrapperApplies(wrapper, node.expression)) continue;
          const program = argumentAt(node, wrapper.argument);
          if (program === "absent") continue;
          const position = Number(wrapper.argument[0]);
          const script =
            wrapper.argument.length === 1 &&
            program !== undefined &&
            runsScript(program, node.arguments[position + 1], bindings.constants);
          record(node, program, hasShellOption(node.arguments) || script);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}

// Native sources and shell scripts the scan covers. Rust and C start programs through a few
// calls; a shell script is itself a series of program starts, so the whole file is one entry.
function findInNative(file: SourceFile): Array<ProgramFinding> {
  if (file.path.endsWith(".sh")) {
    return [{ kind: "shell", path: file.path, line: 1, key: `${file.path}#<script>` }];
  }
  const findings: Array<ProgramFinding> = [];
  file.content.split("\n").forEach((text, index) => {
    const line = index + 1;
    for (const match of text.matchAll(
      /\b(?:Command::new|exec[lv]p?e?|std\.process\.Child\.init)\s*\(\s*(?:"([^"]+)")?/g,
    )) {
      if (match[1] !== undefined) {
        findings.push({ kind: "program", path: file.path, line, name: match[1] });
      } else {
        findings.push({ kind: "variable", path: file.path, line, key: `${file.path}#<native>` });
      }
    }
    if (/\b(?:system|popen|posix_spawnp?)\s*\(/.test(text)) {
      findings.push({ kind: "shell", path: file.path, line, key: `${file.path}#<native>` });
    }
  });
  return findings;
}

export function findProgramStarts(
  file: SourceFile,
  wrappers: ReadonlyArray<Wrapper>,
): ReadonlyArray<ProgramFinding> {
  if (/\.(?:[cm]?[jt]sx?)$/.test(file.path)) return findInScript(file, wrappers);
  if (/\.(?:rs|c|h|zig|sh)$/.test(file.path)) return findInNative(file);
  return [];
}

type Section = "programs" | "variable" | "shell" | "wrappers";

export interface ProgramEntry {
  readonly section: Section;
  readonly name: string;
  readonly wrapper: Wrapper | undefined;
  readonly reason: string;
  readonly line: number;
}

export function parseProgramList(source: string): ReadonlyArray<ProgramEntry> {
  let section: Section = "programs";
  return source.split("\n").flatMap((raw, index): ReadonlyArray<ProgramEntry> => {
    const text = raw.trim();
    if (text.length === 0 || text.startsWith("#")) return [];
    const header = /^\[(programs|variable|shell|wrappers)\]$/.exec(text);
    if (header !== null) {
      section = header[1] as Section;
      return [];
    }
    const words = text.split(/\s+/);
    const name = words[0]!;
    if (section !== "wrappers") {
      return [
        { section, name, wrapper: undefined, reason: words.slice(1).join(" "), line: index + 1 },
      ];
    }
    const callee = words[1] ?? "";
    const argument = (words[2] ?? "").split(".");
    return [
      {
        section,
        name,
        wrapper: { key: name, callee, argument },
        reason: words.slice(3).join(" "),
        line: index + 1,
      },
    ];
  });
}

function describeFinding(finding: ProgramFinding): { found: string; action: string } {
  switch (finding.kind) {
    case "program":
      return {
        found: `starts "${finding.name}"`,
        action: `remove it, or add "${finding.name}" under [programs] in ${programListPath} with a one-line reason`,
      };
    case "variable":
      return {
        found: `starts a program whose name is not a literal, in ${finding.key.slice(finding.key.indexOf("#") + 1)}`,
        action: `pass a literal name, or add "${finding.key}" under [variable] in ${programListPath} saying where the name comes from; a function that starts what its caller names goes under [wrappers]`,
      };
    case "shell":
      return {
        found: `runs a command line through a shell, in ${finding.key.slice(finding.key.indexOf("#") + 1)}`,
        action: `pass the program and its arguments separately, or add "${finding.key}" under [shell] in ${programListPath} with a one-line reason`,
      };
  }
}

export function checkPrograms(
  files: ReadonlyArray<SourceFile>,
  entries: ReadonlyArray<ProgramEntry>,
): ReadonlyArray<CheckProblem> {
  const problems: Array<CheckProblem> = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const location = `${programListPath}:${entry.line}`;
    if (seen.has(`${entry.section}:${entry.name}`)) {
      problems.push({
        location,
        found: `"${entry.name}" is listed twice`,
        action: "keep one entry",
      });
    }
    seen.add(`${entry.section}:${entry.name}`);
    if (entry.section !== "programs" && !/^[^#\s]+#[^#\s]+$/.test(entry.name)) {
      problems.push({
        location,
        found: `"${entry.name}" is not a file and function name`,
        action: "write it as path/to/file.ts#functionName, as the check prints it",
      });
    }
    if (
      entry.wrapper !== undefined &&
      (entry.wrapper.callee.length === 0 || !/^\d+(\.\w+)*$/.test(entry.wrapper.argument.join(".")))
    ) {
      problems.push({
        location,
        found: `wrapper "${entry.name}" does not say how it is called`,
        action:
          "after the file and function, write the name callers use and where the program is, such as `run 0.command`",
      });
    }
    if (entry.reason.length === 0) {
      problems.push({
        location,
        found: `"${entry.name}" has no reason`,
        action: "write one line saying why z3code starts it",
      });
    }
  }
  const wrappers = entries.flatMap((entry) => (entry.wrapper === undefined ? [] : [entry.wrapper]));
  const keys = (section: Section) =>
    new Set(entries.filter((entry) => entry.section === section).map((entry) => entry.name));
  const programs = keys("programs");
  const variables = new Set([...keys("variable"), ...keys("wrappers")]);
  const shells = keys("shell");
  const used = new Set<string>();
  for (const file of files) {
    for (const finding of findProgramStarts(file, wrappers)) {
      const id = finding.kind === "program" ? finding.name : finding.key;
      const listed =
        finding.kind === "program"
          ? programs.has(id)
          : finding.kind === "variable"
            ? variables.has(id)
            : shells.has(id);
      if (listed) {
        used.add(`${finding.kind === "variable" ? "variable" : finding.kind}:${id}`);
        continue;
      }
      problems.push({ location: `${finding.path}:${finding.line}`, ...describeFinding(finding) });
    }
  }
  for (const entry of entries) {
    const kind =
      entry.section === "programs" ? "program" : entry.section === "shell" ? "shell" : "variable";
    if (used.has(`${kind}:${entry.name}`)) continue;
    problems.push({
      location: `${programListPath}:${entry.line}`,
      found:
        entry.section === "programs"
          ? `"${entry.name}" is no longer started anywhere`
          : entry.section === "shell"
            ? `"${entry.name}" no longer runs a shell command line`
            : entry.section === "wrappers"
              ? `"${entry.name}" no longer starts a program its caller names`
              : `"${entry.name}" no longer starts a program whose name is not a literal`,
      action: "delete the entry",
    });
  }
  return problems;
}

export function runProgramCheck(): {
  readonly entries: ReadonlyArray<ProgramEntry>;
  readonly problems: ReadonlyArray<CheckProblem>;
} {
  const entries = parseProgramList(readRepoFile(programListPath));
  return { entries, problems: checkPrograms(readScannedSources(), entries) };
}

if (isMainModule(import.meta.url)) {
  const { entries, problems } = runProgramCheck();
  reportProblems(
    "check-programs",
    problems,
    `${entries.length} listed programs, start points and wrappers, every program start is listed`,
    `Every program z3code's source can start needs a reviewed reason; see the header of ${programListPath}.`,
  );
}
